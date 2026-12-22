// Google sign-in: OAuth 2 with PKCE and a loopback redirect, as desktop apps do (the Mail plugin
// signs in the same way). The worker listens on 127.0.0.1 for the browser to come back; when it
// cannot, the panel pastes the address the browser landed on.
import { createHash, randomBytes } from 'node:crypto'

/** The person's own Google "Desktop app" OAuth client. */
export type OAuthApp = { clientId: string; clientSecret: string }

export type Tokens = { access: string; refresh: string | null; expiresAt: number }

type Fail = Error & { code?: string; status?: number }

export function fail(code: string, message: string, status?: number): Fail {
  const error: Fail = new Error(message)
  error.code = code
  if (status !== undefined) error.status = status
  return error
}

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const TOKEN_URL = 'https://oauth2.googleapis.com/token'

export const SCOPES = [
  'openid',
  'email',
  'profile',
  // See every file and shared drive, upload, make folders. The plugin never deletes, moves or
  // renames: it has no code for it.
  'https://www.googleapis.com/auth/drive'
]

const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export type Flow = { id: string; verifier: string; state: string; redirectUri: string; url: string }

/** The browser address for a sign-in. Google wants 127.0.0.1 with the port. */
export function makeFlow(app: OAuthApp, port: number): Flow {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  const redirectUri = `http://127.0.0.1:${port}/`
  const params = new URLSearchParams({
    client_id: app.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    // A refresh token every time, so an account added again keeps working.
    access_type: 'offline',
    prompt: 'consent select_account'
  })
  return { id: b64url(randomBytes(9)), verifier, state, redirectUri, url: `${AUTH_URL}?${params}` }
}

/** The code from the address the browser landed on, checked against the flow's state. */
export function codeFrom(flow: Flow, redirect: string): string {
  let url: URL
  try {
    url = new URL(redirect.trim())
  } catch {
    throw fail('invalid_params', "Incolla l'indirizzo intero dalla barra del browser (comincia con http://).")
  }
  // The state first: a request that is not this sign-in's says nothing about it.
  if (url.searchParams.get('state') !== flow.state) throw fail('invalid_params', "Questo indirizzo è di un altro accesso. Ricomincia.")
  const error = url.searchParams.get('error')
  if (error) throw fail('not_permitted', `Accesso rifiutato: ${url.searchParams.get('error_description') ?? error}`)
  const code = url.searchParams.get('code')
  if (!code) throw fail('invalid_params', "L'indirizzo non ha il codice. Incolla quello che il browser mostra dopo che hai dato l'accesso.")
  return code
}

async function tokenCall(app: OAuthApp, body: Record<string, string>): Promise<Tokens & { idToken?: string }> {
  const form = new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, ...body })
  let response: Response
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
      // Short: a renewal happens inside a panel request, which Orca ends after 30 s.
      signal: AbortSignal.timeout(12_000)
    })
  } catch (error) {
    throw fail('unavailable', `Google non risponde: ${(error as Error).message}`)
  }
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok || typeof json.access_token !== 'string') {
    const why = String(json.error_description ?? json.error ?? response.status).split('\n')[0].slice(0, 300)
    // invalid_grant: the refresh token was revoked or expired. The account must sign in again.
    const code = json.error === 'invalid_grant' ? 'not_permitted' : 'action_failed'
    throw fail(code, `Accesso non riuscito: ${why}`, response.status)
  }
  return {
    access: json.access_token,
    refresh: typeof json.refresh_token === 'string' ? json.refresh_token : null,
    expiresAt: Date.now() + (Number(json.expires_in) || 3600) * 1000,
    idToken: typeof json.id_token === 'string' ? json.id_token : undefined
  }
}

export function exchange(flow: Flow, app: OAuthApp, code: string) {
  return tokenCall(app, { grant_type: 'authorization_code', code, redirect_uri: flow.redirectUri, code_verifier: flow.verifier })
}

export function refresh(app: OAuthApp, refreshToken: string) {
  return tokenCall(app, { grant_type: 'refresh_token', refresh_token: refreshToken })
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const PAGE = (title: string, line: string) =>
  `<!doctype html><meta charset="utf-8"><title>${escape(title)}</title>` +
  `<body style="font:16px system-ui;background:#1b1b1b;color:#e8e8e8;display:grid;place-items:center;height:90vh">` +
  `<div><h2>${escape(title)}</h2><p>${escape(line)}</p></div>`

export type Listener = { port: number; close(): void }

/**
 * A server on 127.0.0.1 (and ::1, as some browsers resolve localhost there first) that hands each
 * request with a code or an error to `onRedirect` until one signs in; then it closes. A request
 * that fails (another sign-in's state, a refusal) does not end it. Null when Node's http is not
 * there: the panel then asks for the address by hand.
 */
export async function listen(
  onRedirect: (url: string) => Promise<string | null>,
  log: (m: string) => void,
  /** Whether a request belongs to this sign-in (its state); others get a 404 and change nothing. */
  accepts: (params: URLSearchParams) => boolean
): Promise<Listener | null> {
  let http: typeof import('node:http')
  try {
    http = await import('node:http')
  } catch {
    return null
  }
  const servers: import('node:http').Server[] = []
  let done = false
  const close = () => {
    for (const s of servers) s.close()
  }
  const handler = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => {
    const url = `http://127.0.0.1${req.url ?? '/'}`
    let params: URLSearchParams
    try {
      params = new URL(url).searchParams
    } catch {
      // A throw here would be uncaught and stop the worker.
      res.writeHead(400).end()
      return
    }
    if (done || (!params.has('code') && !params.has('error')) || !accepts(params)) {
      res.writeHead(404).end()
      return
    }
    onRedirect(url)
      .then((problem) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        if (problem) {
          res.end(PAGE('Non collegato', problem))
          return
        }
        done = true
        res.end(PAGE('Drive collegato', 'Puoi chiudere questa scheda e tornare in Orca.'))
        setTimeout(close, 500)
      })
      .catch((e: Error) => {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(PAGE('Non collegato', e.message))
      })
  }
  const start = (host: string, port: number) =>
    new Promise<number>((resolve, reject) => {
      const server = http.createServer(handler)
      server.once('error', reject)
      server.listen(port, host, () => {
        // A later error with no listener would stop the worker: it only goes to the log.
        server.on('error', (e: Error) => log(`loopback server: ${e.message}`))
        // The worker process stays up for Orca anyway; the port alone must not keep it alive.
        server.unref()
        servers.push(server)
        const address = server.address()
        resolve(typeof address === 'object' && address ? address.port : port)
      })
    })
  try {
    const port = await start('127.0.0.1', 0)
    // ::1 on the same port is a bonus: a machine without IPv6 just skips it.
    await start('::1', port).catch((e: Error) => log(`no ::1 listener: ${e.message}`))
    // Ten minutes to sign in, then the port closes.
    const timer = setTimeout(close, 10 * 60_000) as unknown as { unref?: () => void }
    timer.unref?.()
    return { port, close }
  } catch (e) {
    log(`loopback server failed: ${(e as Error).message}`)
    close()
    return null
  }
}

/** The email and name inside Google's id_token (already trusted: it came over TLS from Google). */
export function idClaims(idToken: string | undefined): { email: string; name: string } | null {
  if (!idToken) return null
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    return payload.email ? { email: String(payload.email), name: String(payload.name ?? '') } : null
  } catch {
    return null
  }
}
