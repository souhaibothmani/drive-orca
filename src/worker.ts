// The plugin's worker: the only part that talks to Google (panel frames have no network). It keeps
// the OAuth client secret and each account's refresh token in Orca's secrets (the system keychain),
// the access tokens in memory, and nothing of the files on disk but what the person downloads or
// copies. It never deletes, moves or renames a file: there is no code for it.
import type { OrcaWorkerApi } from 'orca/worker'
import { randomBytes } from 'node:crypto'
import { clearCopies, copyToClipboard } from './clip.ts'
import { API, DETAIL_FIELDS, FOLDER, UPLOAD_API, cleanName, exportFor, freeName, isGoogleType, listQuery, toDetails, toDriveRow, toItem } from './drive.ts'
import type { ListAsk } from './drive.ts'
import { codeFrom, exchange, fail, idClaims, listen, makeFlow, refresh } from './oauth.ts'
import type { Flow, Listener, OAuthApp, Tokens } from './oauth.ts'
import type { Account, Details, Item, Listing, Setup, View } from './protocol'

const APP_KEY = 'app'
const APP_SECRET = 'app.secret'
const ACCOUNTS_KEY = 'accounts'
const tokenKey = (id: string) => `token.${id}`

/** A token this close to its end is renewed before a call. */
const TOKEN_MARGIN_MS = 60_000
/** Files up to this size are uploaded, downloaded or copied. */
export const UPLOAD_MAX = 200 * 1024 * 1024
export const DOWNLOAD_MAX = 500 * 1024 * 1024
export const COPY_MAX = 100 * 1024 * 1024
/** A preview image at most this big goes to the panel (an answer is capped at 1 MiB). */
const THUMB_MAX = 700 * 1024
/** Uploads up to this size go in one request; bigger ones in resumable pieces of RESUMABLE_PIECE. */
const SIMPLE_MAX = 5 * 1024 * 1024
const RESUMABLE_PIECE = 8 * 1024 * 1024
/** An upload not finished in this time is dropped. */
const UPLOAD_IDLE_MS = 15 * 60_000

const VIEWS: View[] = ['mydrive', 'recent', 'shared', 'starred', 'drives', 'search']
const ID = /^[A-Za-z0-9_-]{1,200}$/

type Fail = Error & { code?: string; status?: number }

/** Orca checks answers as strict JSON: no `undefined` anywhere. */
export function jsonOnly<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

/** Tests: where downloads go, and the clipboard. */
let downloadsDir: (() => Promise<string>) | null = null
let clipboard = copyToClipboard
export function useTestHooks(hooks: { downloads?: () => Promise<string>; clipboard?: typeof copyToClipboard }): void {
  if (hooks.downloads) downloadsDir = hooks.downloads
  if (hooks.clipboard) clipboard = hooks.clipboard
}

export default function activate(orca: OrcaWorkerApi): void {
  const log = (m: string) => orca.log(m)
  const serve = ((name: string, fn: (input: never) => unknown) =>
    orca.panels.handle(name as never, (async (input: never) => jsonOnly(await fn((input ?? {}) as never))) as never)) as (name: string, fn: (input: Record<string, unknown>) => unknown) => void

  const access = new Map<string, Tokens>()
  const renewing = new Map<string, Promise<string>>()

  // ---------- storage and secrets ----------

  async function stored<T>(key: string, ok: (v: unknown) => boolean, fallback: T): Promise<T> {
    try {
      const v = await orca.storage.get(key)
      return ok(v) ? (v as T) : fallback
    } catch {
      return fallback
    }
  }

  async function canStore(): Promise<boolean> {
    try {
      const { status } = await orca.host.call('secrets.protection')
      return status === 'os-keyring'
    } catch {
      return false
    }
  }

  const accounts = () => stored<Account[]>(ACCOUNTS_KEY, Array.isArray, [])

  async function app(): Promise<OAuthApp | null> {
    const a = await stored<{ clientId?: string } | null>(APP_KEY, (v) => !!v && typeof v === 'object', null)
    if (!a?.clientId) return null
    const secret = await orca.secrets.get(APP_SECRET).catch(() => null)
    return secret ? { clientId: a.clientId, clientSecret: secret } : null
  }

  async function setup(): Promise<Setup> {
    const a = await stored<{ clientId?: string } | null>(APP_KEY, (v) => !!v && typeof v === 'object', null)
    const has = !!(await app())
    return { hasApp: has, clientId: a?.clientId ?? null, canStore: await canStore(), accounts: await accounts() }
  }

  /** Writes to the account list one at a time. */
  let lock: Promise<unknown> = Promise.resolve()
  function locked<T>(work: () => Promise<T>): Promise<T> {
    const run = lock.then(work)
    lock = run.catch(() => undefined)
    return run
  }

  // ---------- tokens and calls ----------

  async function token(accountId: string): Promise<string> {
    const t = access.get(accountId)
    if (t && t.expiresAt - TOKEN_MARGIN_MS > Date.now()) return t.access
    let p = renewing.get(accountId)
    if (!p) {
      p = (async () => {
        if (!(await accounts()).some((a) => a.id === accountId)) throw fail('invalid_params', 'Questo account non è più collegato.')
        const a = await app()
        if (!a) throw fail('not_permitted', "Manca l'app OAuth di Google: salvala in Impostazioni.")
        const r = await orca.secrets.get(tokenKey(accountId)).catch(() => null)
        if (!r) throw fail('not_permitted', 'Questo account deve entrare di nuovo: toglilo e aggiungilo.')
        const fresh = await refresh(a, r)
        access.set(accountId, fresh)
        return fresh.access
      })().finally(() => renewing.delete(accountId))
      renewing.set(accountId, p)
    }
    return p
  }

  type Ask = {
    method?: string
    query?: Record<string, string>
    body?: BodyInit
    headers?: Record<string, string>
    timeoutMs?: number
    /** A status that is an answer, not a failure (308 "go on" of a resumable upload). */
    also?: number
  }

  /** A Drive call with the account's token; one renewal and one more try on a 401. */
  async function call(accountId: string, url: string, ask: Ask = {}): Promise<Response> {
    const full = url + (ask.query ? '?' + new URLSearchParams(ask.query).toString() : '')
    for (let attempt = 0; ; attempt++) {
      const value = await token(accountId)
      let response: Response
      try {
        response = await fetch(full, {
          method: ask.method ?? 'GET',
          headers: { Authorization: `Bearer ${value}`, ...(ask.headers ?? {}) },
          body: ask.body,
          // A resumable upload answers 308 with no address: an answer, not a redirect.
          redirect: ask.also === 308 ? 'manual' : 'follow',
          signal: AbortSignal.timeout(ask.timeoutMs ?? 25_000)
        })
      } catch (error) {
        const e = error as Error
        log(`network: ${e?.name}: ${e?.message}`)
        throw fail('unavailable', e?.name === 'TimeoutError' ? 'Google Drive non risponde (tempo scaduto).' : 'Google Drive non risponde.')
      }
      if (response.status === 401 && attempt === 0) {
        if (access.get(accountId)?.access === value) access.delete(accountId)
        continue
      }
      if (!response.ok && response.status !== ask.also) throw await problem(response)
      return response
    }
  }

  /** Google's error in a sentence; the codes the panel knows. */
  async function problem(response: Response): Promise<Fail> {
    const json = (await response.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } }
    const reason = json.error?.errors?.[0]?.reason ?? ''
    const message = (json.error?.message ?? '').slice(0, 300)
    log(`drive ${response.status} ${reason}`)
    if (response.status === 401) return fail('not_permitted', 'Google ha rifiutato la sessione: togli l\'account e aggiungilo di nuovo.', 401)
    if (response.status === 403 && /accessNotConfigured|SERVICE_DISABLED/i.test(reason + message))
      return fail('not_permitted', 'La Google Drive API non è attiva nel progetto Google Cloud dell\'app OAuth. Attivala (API e servizi, Libreria, Google Drive API), poi riprova.', 403)
    if (response.status === 403 && /insufficient/i.test(reason + message)) return fail('not_permitted', 'Questo account non ha dato l\'accesso a Drive: toglilo e aggiungilo di nuovo.', 403)
    if (response.status === 403 || response.status === 429) return fail('rate_limited', `Google Drive: ${message || 'troppe richieste, riprova tra poco.'}`, response.status)
    if (response.status === 404) return fail('invalid_params', 'Questo file non c\'è più, o questo account non lo vede.', 404)
    return fail('action_failed', `Google Drive ha risposto ${response.status}${message ? `: ${message}` : ''}.`, response.status)
  }

  const json = async <T>(r: Response) => (await r.json()) as T

  async function account(accountId: unknown): Promise<Account> {
    const a = (await accounts()).find((x) => x.id === accountId)
    if (!a) throw fail('invalid_params', 'Questo account non è più collegato.')
    return a
  }

  const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v)

  // ---------- sign-in ----------

  type Pending = { flow: Flow; app: OAuthApp; listener: Listener | null; finishing: Promise<Setup> | null }
  const flows = new Map<string, Pending>()

  async function finish(flowId: string, redirect: string): Promise<Setup> {
    const p = flows.get(flowId)
    if (!p) throw fail('conflict', 'Questo accesso è finito. Ricomincia.')
    // The browser and a paste can both arrive: one finish runs, the other waits for it.
    if (!p.finishing) {
      const run = connect(p, redirect)
      p.finishing = run
      run.then(
        () => {
          p.listener?.close()
          flows.delete(flowId)
          orca.panels.post('account.flow', { flowId, ok: true })
        },
        (e: Error) => {
          if (p.finishing === run) p.finishing = null
          orca.panels.post('account.flow', { flowId, ok: false, error: e.message })
        }
      )
    }
    return p.finishing
  }

  async function connect(p: Pending, redirect: string): Promise<Setup> {
    const tokens = await exchange(p.flow, p.app, codeFrom(p.flow, redirect))
    if (!tokens.refresh) throw fail('action_failed', "Google non ha dato il token di rinnovo. Togli l'accesso dell'app dal tuo account Google, poi riprova.")
    const who = idClaims(tokens.idToken)
    if (!who?.email) throw fail('action_failed', "L'accesso non ha detto quale account è.")
    const id = `google:${who.email.toLowerCase()}`
    await locked(async () => {
      const now = await app()
      if (!now || now.clientId !== p.app.clientId) throw fail('conflict', "L'app OAuth è cambiata durante l'accesso. Ricomincia.")
      await orca.secrets.set(tokenKey(id), tokens.refresh!)
      const list = (await accounts()).filter((a) => a.id !== id)
      await orca.storage.set(ACCOUNTS_KEY, [...list, { id, email: who.email, name: who.name }])
    })
    access.set(id, tokens)
    log('account connected')
    orca.panels.post('accounts.changed', { accountId: id })
    return setup()
  }

  serve('setup.get', () => setup())

  serve('app.save', (input) =>
    locked(async () => {
      const clientId = typeof input.clientId === 'string' ? input.clientId.trim() : ''
      const secret = typeof input.clientSecret === 'string' ? input.clientSecret.trim() : ''
      if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw fail('invalid_params', "L'ID client finisce con .apps.googleusercontent.com: incollalo intero.")
      if (!secret) throw fail('invalid_params', 'Incolla anche il client secret.')
      if (!(await canStore())) throw fail('not_permitted', 'Orca non può custodire il secret su questo computer (manca il portachiavi del sistema).')
      const before = await stored<{ clientId?: string } | null>(APP_KEY, (v) => !!v && typeof v === 'object', null)
      // Tokens belong to the client that issued them: a new client cannot renew them.
      if (before?.clientId && before.clientId !== clientId && (await accounts()).length)
        throw fail('invalid_params', "Togli prima gli account: i loro accessi valgono solo con l'app OAuth di prima.")
      await orca.secrets.set(APP_SECRET, secret)
      await orca.storage.set(APP_KEY, { clientId })
      return setup()
    })
  )

  serve('account.start', async () => {
    const a = await app()
    if (!a) throw fail('invalid_params', "Prima salva l'ID client e il secret dell'app OAuth.")
    // One sign-in at a time; an old one stops listening.
    for (const [id, p] of flows) {
      p.listener?.close()
      flows.delete(id)
    }
    let flowId = ''
    let state = ''
    const listener = await listen(
      async (url) => {
        try {
          await finish(flowId, url)
          return null
        } catch (e) {
          return (e as Error).message
        }
      },
      log,
      (params) => state !== '' && params.get('state') === state
    )
    // No local server: any port; the browser will not reach it and the panel pastes the address.
    const flow = makeFlow(a, listener?.port ?? 53682)
    flowId = flow.id
    state = flow.state
    flows.set(flow.id, { flow, app: a, listener, finishing: null })
    return { flowId: flow.id, url: flow.url, pasted: !listener }
  })

  serve('account.finish', (input) => finish(String(input.flowId ?? ''), String(input.redirect ?? '')))

  serve('account.remove', (input) =>
    locked(async () => {
      const id = String(input.accountId ?? '')
      const r = await orca.secrets.get(tokenKey(id)).catch(() => null)
      // The access goes at Google too (best effort: offline, the token stays valid there).
      if (r) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: r }), signal: AbortSignal.timeout(8000) }).catch(() => undefined)
      await orca.secrets.delete(tokenKey(id)).catch(() => undefined)
      access.delete(id)
      await orca.storage.set(ACCOUNTS_KEY, (await accounts()).filter((a) => a.id !== id))
      orca.panels.post('accounts.changed', { accountId: id })
      return setup()
    })
  )

  // ---------- lists ----------

  serve('files.list', async (input): Promise<Listing> => {
    const a = await account(input.accountId)
    const view = input.view as View
    if (!VIEWS.includes(view)) throw fail('invalid_params', 'Vista non valida.')
    const folder = input.folder == null ? null : isId(input.folder) ? input.folder : null
    if (input.folder != null && !folder) throw fail('invalid_params', 'Cartella non valida.')
    const drive = input.drive == null ? null : isId(input.drive) ? input.drive : null
    const pageToken = typeof input.pageToken === 'string' && input.pageToken.length < 2000 ? input.pageToken : null
    if (view === 'drives' && !folder) {
      const r = await json<{ drives?: unknown[]; nextPageToken?: string }>(
        await call(a.id, `${API}/drives`, { query: { pageSize: '100', fields: 'nextPageToken,drives(id,name,createdTime)', ...(pageToken ? { pageToken } : {}) } })
      )
      return { items: (r.drives ?? []).map(toDriveRow).filter((d) => d.id), next: r.nextPageToken ?? null, loadedAt: Date.now() }
    }
    const query = typeof input.query === 'string' ? input.query.trim().slice(0, 200) : ''
    if (view === 'search' && !folder && !query) return { items: [], next: null, loadedAt: Date.now() }
    const ask: ListAsk = { view, folder, drive, query, pageToken }
    const r = await json<{ files?: unknown[]; nextPageToken?: string }>(await call(a.id, `${API}/files`, { query: listQuery(ask) }))
    return { items: (r.files ?? []).map(toItem).filter((f) => f.id), next: r.nextPageToken ?? null, loadedAt: Date.now() }
  })

  async function details(accountId: string, id: string): Promise<Details> {
    return toDetails(await json(await call(accountId, `${API}/files/${encodeURIComponent(id)}`, { query: { fields: DETAIL_FIELDS, supportsAllDrives: 'true' } })))
  }

  serve('file.get', async (input) => {
    const a = await account(input.accountId)
    if (!isId(input.id)) throw fail('invalid_params', 'File non valido.')
    return details(a.id, input.id)
  })

  /** A preview of the file (Drive's own thumbnail, bigger), as a data address; null without one. */
  serve('file.thumb', async (input) => {
    const a = await account(input.accountId)
    if (!isId(input.id)) throw fail('invalid_params', 'File non valido.')
    const f = await json<{ thumbnailLink?: string }>(await call(a.id, `${API}/files/${encodeURIComponent(input.id)}`, { query: { fields: 'thumbnailLink', supportsAllDrives: 'true' } }))
    const link = f.thumbnailLink
    if (!link || !/^https:\/\/[a-z0-9.-]+\.(googleusercontent|google)\.com\//.test(link)) return { src: null }
    for (const size of [800, 400]) {
      const r = await call(a.id, link.replace(/=s\d+$/, `=s${size}`)).catch(() => null)
      if (!r) return { src: null }
      const type = (r.headers.get('content-type') ?? '').split(';')[0]
      if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) return { src: null }
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length <= THUMB_MAX) return { src: `data:${type};base64,${buf.toString('base64')}` }
    }
    return { src: null }
  })

  /** The bytes of a file: its own, or a Google file exported (PDF, a sheet as Excel). */
  async function bytesOf(accountId: string, d: Details, max: number): Promise<{ data: Buffer; name: string }> {
    if (d.folder) throw fail('invalid_params', 'Una cartella non si scarica da qui: aprila in Drive.')
    const ex = exportFor(d.mime)
    if (!ex && isGoogleType(d.mime)) throw fail('invalid_params', 'Questo tipo di file Google non si scarica: aprilo in Drive.')
    if (d.size !== null && d.size > max) throw fail('invalid_params', `File troppo grande (oltre ${Math.round(max / 1048576)} MB): aprilo in Drive.`)
    const id = encodeURIComponent(d.target ?? d.id)
    const r = ex
      ? await call(accountId, `${API}/files/${id}/export`, { query: { mimeType: ex.mime }, timeoutMs: 110_000 })
      : await call(accountId, `${API}/files/${id}`, { query: { alt: 'media', supportsAllDrives: 'true' }, timeoutMs: 110_000 })
    const data = Buffer.from(await r.arrayBuffer())
    if (data.length > max) throw fail('invalid_params', `File troppo grande (oltre ${Math.round(max / 1048576)} MB): aprilo in Drive.`)
    const base = cleanName(d.name)
    const name = ex && !base.toLowerCase().endsWith(`.${ex.ext}`) ? `${base}.${ex.ext}` : base
    return { data, name }
  }

  async function downloads(): Promise<string> {
    if (downloadsDir) return downloadsDir()
    const { homedir } = await import('node:os')
    const { join } = await import('node:path')
    return join(homedir(), 'Downloads')
  }

  serve('file.download', async (input) => {
    const a = await account(input.accountId)
    if (!isId(input.id)) throw fail('invalid_params', 'File non valido.')
    const d = await details(a.id, input.id)
    const { data, name } = await bytesOf(a.id, d, DOWNLOAD_MAX)
    const { mkdir, stat, writeFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    const dir = await downloads()
    await mkdir(dir, { recursive: true })
    // "wx": never over a file already there, even one that appeared meanwhile.
    for (let tries = 0; ; tries++) {
      const free = await freeName(name, async (n) => !!(await stat(join(dir, n)).catch(() => null)))
      try {
        await writeFile(join(dir, free), data, { flag: 'wx' })
        log(`downloaded ${data.length} bytes`)
        return { name: free, folder: 'Download' }
      } catch (e) {
        if ((e as { code?: string }).code !== 'EEXIST' || tries > 3) throw fail('action_failed', `Non riesco a salvare in Download: ${(e as Error).message}`)
      }
    }
  })

  const copiesDir = async () => {
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    return join(tmpdir(), 'drive-orca-copies')
  }
  // Copied files of an earlier run do not stay.
  void copiesDir().then((d) => clearCopies(d)).catch(() => undefined)

  /** The file itself on the clipboard (macOS): paste it in Orca, Finder, Mail or a chat. */
  serve('file.copy', async (input) => {
    const a = await account(input.accountId)
    if (!isId(input.id)) throw fail('invalid_params', 'File non valido.')
    if (process.platform !== 'darwin') throw fail('invalid_params', 'Copiare un file si può solo su macOS. Usa Scarica.')
    const d = await details(a.id, input.id)
    const { data, name } = await bytesOf(a.id, d, COPY_MAX)
    const done = await clipboard(name, [{ name, data }], await copiesDir())
    if (!done.files) throw fail('action_failed', 'Il file non è andato negli appunti. Usa Scarica.')
    return { name }
  })

  serve('text.copy', async (input) => {
    const text = typeof input.text === 'string' ? input.text.slice(0, 4000) : ''
    if (!text) throw fail('invalid_params', 'Niente da copiare.')
    await clipboard(text, [], await copiesDir())
    return { ok: true }
  })

  serve('folder.create', async (input): Promise<Item> => {
    const a = await account(input.accountId)
    const parent = input.parent === 'root' || isId(input.parent) ? String(input.parent) : null
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, 255) : ''
    if (!parent) throw fail('invalid_params', 'Cartella non valida.')
    if (!name) throw fail('invalid_params', 'Scrivi il nome della cartella.')
    const r = await call(a.id, `${API}/files`, {
      method: 'POST',
      query: { supportsAllDrives: 'true', fields: 'id,name,mimeType,modifiedTime,owners(displayName,me),shared,starred,webViewLink,hasThumbnail,driveId' },
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] })
    })
    log('folder created')
    return toItem(await r.json())
  })

  // ---------- uploads ----------

  type Upload = { accountId: string; parent: string; name: string; mime: string; size: number; parts: Buffer[]; got: number; timer: ReturnType<typeof setTimeout> }
  const uploads = new Map<string, Upload>()
  const drop = (id: string) => {
    const u = uploads.get(id)
    if (u) clearTimeout(u.timer)
    uploads.delete(id)
  }

  serve('upload.start', async (input) => {
    const a = await account(input.accountId)
    const parent = input.parent === 'root' || isId(input.parent) ? String(input.parent) : null
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, 255) : ''
    const size = Number(input.size)
    if (!parent) throw fail('invalid_params', 'Cartella non valida.')
    if (!name) throw fail('invalid_params', 'Il file non ha un nome.')
    if (!Number.isInteger(size) || size < 0 || size > UPLOAD_MAX) throw fail('invalid_params', `File fino a ${UPLOAD_MAX / 1048576} MB.`)
    const mime = typeof input.mime === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(input.mime) ? input.mime : 'application/octet-stream'
    const id = randomBytes(8).toString('hex')
    uploads.set(id, { accountId: a.id, parent, name, mime, size, parts: [], got: 0, timer: setTimeout(() => uploads.delete(id), UPLOAD_IDLE_MS) })
    return { uploadId: id }
  })

  serve('upload.part', async (input) => {
    const id = String(input.uploadId ?? '')
    const u = uploads.get(id)
    if (!u) throw fail('conflict', 'Questo caricamento non è più aperto.')
    if (input.index !== u.parts.length || typeof input.data !== 'string') throw fail('invalid_params', 'I pezzi devono arrivare in ordine.')
    const buf = Buffer.from(input.data, 'base64')
    if (u.got + buf.length > u.size) {
      drop(id)
      throw fail('invalid_params', 'Più dati della dimensione del file.')
    }
    u.parts.push(buf)
    u.got += buf.length
    return { ok: true }
  })

  serve('upload.cancel', async (input) => {
    drop(String(input.uploadId ?? ''))
    return { ok: true }
  })

  /** Sends the file to Drive in the background; the panel hears `upload.done` (and `upload.progress`). */
  serve('upload.finish', async (input) => {
    const id = String(input.uploadId ?? '')
    const u = uploads.get(id)
    if (!u) throw fail('conflict', 'Questo caricamento non è più aperto.')
    drop(id)
    if (u.got !== u.size) throw fail('invalid_params', 'Il file non è arrivato intero.')
    const data = Buffer.concat(u.parts)
    send(id, u, data).then(
      (item) => {
        log(`uploaded ${data.length} bytes`)
        orca.panels.post('upload.done', { uploadId: id, item })
      },
      (e: Error) => orca.panels.post('upload.done', { uploadId: id, error: e.message })
    )
    return { ok: true }
  })

  const UPLOAD_FIELDS = 'id,name,mimeType,size,modifiedTime,owners(displayName,me),shared,starred,webViewLink,hasThumbnail,driveId'

  async function send(uploadId: string, u: Upload, data: Buffer): Promise<Item> {
    const meta = JSON.stringify({ name: u.name, parents: [u.parent] })
    const query = { supportsAllDrives: 'true', fields: UPLOAD_FIELDS }
    if (data.length <= SIMPLE_MAX) {
      const boundary = `drive-orca-${randomBytes(8).toString('hex')}`
      const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${u.mime}\r\n\r\n`)
      const tail = Buffer.from(`\r\n--${boundary}--`)
      const r = await call(u.accountId, `${UPLOAD_API}/files`, {
        method: 'POST',
        query: { ...query, uploadType: 'multipart' },
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: Buffer.concat([head, data, tail]),
        timeoutMs: 110_000
      })
      return toItem(await r.json())
    }
    // Resumable: a session, then pieces of 8 MB (a multiple of 256 KB, as Drive asks).
    const start = await call(u.accountId, `${UPLOAD_API}/files`, {
      method: 'POST',
      query: { ...query, uploadType: 'resumable' },
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': u.mime, 'X-Upload-Content-Length': String(data.length) },
      body: meta
    })
    const session = start.headers.get('location')
    if (!session || !session.startsWith(UPLOAD_API)) throw fail('action_failed', 'Google non ha aperto il caricamento.')
    for (let at = 0; at < data.length; at += RESUMABLE_PIECE) {
      const end = Math.min(data.length, at + RESUMABLE_PIECE)
      let r: Response | null = null
      for (let tries = 0; tries < 3 && !r; tries++) {
        r = await call(u.accountId, session, {
          method: 'PUT',
          headers: { 'Content-Range': `bytes ${at}-${end - 1}/${data.length}` },
          body: data.subarray(at, end),
          timeoutMs: 110_000,
          also: 308
        }).catch((e: Fail) => {
          if (tries === 2 || e.code !== 'unavailable') throw e
          return null
        })
      }
      orca.panels.post('upload.progress', { uploadId, at: end, size: data.length })
      // 308: Drive wants the next piece; 200/201: the file is there.
      if (r && (r.status === 200 || r.status === 201)) return toItem(await r.json())
    }
    throw fail('action_failed', 'Google non ha confermato il caricamento.')
  }
}
