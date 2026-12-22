// src/worker.ts's activate(orca) over a fake Orca host and a fake Google behind fetch.
// Invented data only.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, test } from 'node:test'
import activate, { useTestHooks } from '../src/worker.ts'

const CLIENT = '123-abc.apps.googleusercontent.com'
let calls
let google
let downloadsAt
let clips

const idToken = (email, name) => `x.${Buffer.from(JSON.stringify({ email, name })).toString('base64url')}.y`

function fakeGoogle() {
  calls = []
  google = { access: 0, expired: new Set(), status: {}, uploaded: [] }
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url))
    const headers = init.headers ?? {}
    const body = init.body
    calls.push({ method: init.method ?? 'GET', host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), auth: headers.Authorization ?? null, headers, body })
    const json = (v, status = 200, more = {}) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json', ...more } })
    if (u.host === 'oauth2.googleapis.com' && u.pathname === '/token') {
      const form = new URLSearchParams(String(body))
      if (form.get('client_secret') !== 'GOCSPX-secret') return json({ error: 'invalid_client' }, 401)
      google.access++
      if (form.get('grant_type') === 'authorization_code')
        return json({ access_token: 'at' + google.access, refresh_token: 'rt-1', expires_in: 3600, id_token: idToken('robin@example.com', 'Robin Vale') })
      if (form.get('refresh_token') !== 'rt-1') return json({ error: 'invalid_grant' }, 400)
      return json({ access_token: 'at' + google.access, expires_in: 3600 })
    }
    if (u.host === 'oauth2.googleapis.com' && u.pathname === '/revoke') return json({})
    const token = String(headers.Authorization ?? '').replace('Bearer ', '')
    if (!token || google.expired.has(token)) return json({ error: { message: 'Invalid Credentials' } }, 401)
    if (google.status[u.pathname]) return json({ error: { message: 'boom', errors: [{ reason: google.status[u.pathname].reason ?? 'x' }] } }, google.status[u.pathname].code)
    if (u.pathname === '/drive/v3/files' && (init.method ?? 'GET') === 'GET')
      return json({
        nextPageToken: 'p2',
        files: [
          { id: 'f1', name: 'Clienti', mimeType: 'application/vnd.google-apps.folder', owners: [{ displayName: 'Robin Vale', me: true }] },
          { id: 'f2', name: 'Contratto.pdf', mimeType: 'application/pdf', size: '2048', owners: [{ displayName: 'Sam Lee', me: false }], hasThumbnail: true }
        ]
      })
    if (u.pathname === '/drive/v3/files' && init.method === 'POST') {
      const meta = JSON.parse(String(body))
      return json({ id: 'new1', name: meta.name, mimeType: meta.mimeType })
    }
    if (u.pathname === '/drive/v3/drives') return json({ drives: [{ id: 'd1', name: 'Team Vendite' }] })
    if (u.pathname === '/drive/v3/files/f2' && u.searchParams.get('alt') === 'media') return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })
    if (u.pathname === '/drive/v3/files/g1/export') return new Response(new Uint8Array([9, 9]), { status: 200 })
    if (u.pathname === '/drive/v3/files/f2' && u.searchParams.get('fields') === 'thumbnailLink') return json({ thumbnailLink: 'https://lh3.googleusercontent.com/abc=s220' })
    if (u.host === 'lh3.googleusercontent.com') return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } })
    if (u.pathname === '/drive/v3/files/f2') return json({ id: 'f2', name: 'Contratto.pdf', mimeType: 'application/pdf', size: '4', owners: [{ me: true }], hasThumbnail: true })
    if (u.pathname === '/drive/v3/files/g1') return json({ id: 'g1', name: 'Piano', mimeType: 'application/vnd.google-apps.document', owners: [{ me: true }] })
    if (u.pathname === '/drive/v3/files/big') return json({ id: 'big', name: 'Video.mp4', mimeType: 'video/mp4', size: String(900 * 1048576) })
    if (u.pathname === '/upload/drive/v3/files' && u.searchParams.get('uploadType') === 'multipart') {
      google.uploaded.push({ kind: 'multipart', bytes: body.length })
      return json({ id: 'up1', name: 'nota.txt', mimeType: 'text/plain', size: '5' })
    }
    if (u.pathname === '/upload/drive/v3/files' && u.searchParams.get('uploadType') === 'resumable' && !u.searchParams.get('upload_id'))
      return new Response('', { status: 200, headers: { location: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=s1' } })
    if (u.pathname === '/upload/drive/v3/files' && u.searchParams.get('upload_id') === 's1') {
      const range = headers['Content-Range']
      google.uploaded.push({ kind: 'piece', range, bytes: body.length })
      const [, , end, total] = /bytes (\d+)-(\d+)\/(\d+)/.exec(range).map(Number)
      if (end + 1 < total) return new Response('', { status: 308 })
      return json({ id: 'up2', name: 'grande.bin', mimeType: 'application/octet-stream', size: String(total) })
    }
    return json({ error: { message: 'no route ' + u.pathname } }, 404)
  }
}

function fakeOrca({ keyring = true } = {}) {
  const handlers = {}
  const storage = new Map()
  const secrets = new Map()
  const posts = []
  const orca = {
    host: { call: async (name) => (name === 'secrets.protection' ? { status: keyring ? 'os-keyring' : 'unavailable' } : null) },
    panels: { handle: (name, fn) => ((handlers[name] = fn), { dispose() {} }), post: (event, payload) => posts.push({ event, payload }) },
    storage: { get: async (k) => storage.get(k) ?? null, set: async (k, v) => void storage.set(k, v), delete: async (k) => void storage.delete(k) },
    secrets: { get: async (k) => secrets.get(k) ?? null, set: async (k, v) => void secrets.set(k, v), delete: async (k) => void secrets.delete(k) },
    log: () => {}
  }
  activate(orca)
  const ask = (name, input) => handlers[name](input ?? {}, { panel: { id: 'p' } })
  return { ask, storage, secrets, posts }
}

/** Sign in through the paste path (the loopback server is real but not called here). */
async function signedIn(options) {
  const o = fakeOrca(options)
  await o.ask('app.save', { clientId: CLIENT, clientSecret: 'GOCSPX-secret' })
  const { flowId, url } = await o.ask('account.start')
  const state = new URL(url).searchParams.get('state')
  await o.ask('account.finish', { flowId, redirect: `http://127.0.0.1:1/?state=${state}&code=c1` })
  calls.length = 0
  return o
}

const ACCT = 'google:robin@example.com'

beforeEach(async () => {
  fakeGoogle()
  downloadsAt = await mkdtemp(join(tmpdir(), 'drive-test-'))
  clips = []
  useTestHooks({ downloads: async () => downloadsAt, clipboard: async (text, files) => (clips.push({ text, files }), { files: files.length > 0 }) })
})

test('set-up: the client id is checked, the secret goes to the keychain only; no keychain, no save', async () => {
  const o = fakeOrca()
  await assert.rejects(o.ask('app.save', { clientId: 'nope', clientSecret: 'x' }), (e) => e.code === 'invalid_params')
  const s = await o.ask('app.save', { clientId: ` ${CLIENT} `, clientSecret: 'GOCSPX-secret' })
  assert.equal(s.hasApp, true)
  assert.equal(o.secrets.get('app.secret'), 'GOCSPX-secret')
  assert.ok(!JSON.stringify([...o.storage.values()]).includes('GOCSPX'))
  const n = fakeOrca({ keyring: false })
  await assert.rejects(n.ask('app.save', { clientId: CLIENT, clientSecret: 'GOCSPX-secret' }), (e) => e.code === 'not_permitted')
})

test('sign-in: PKCE and offline in the address; the account from the id token; the refresh token in the keychain', async () => {
  const o = fakeOrca()
  await o.ask('app.save', { clientId: CLIENT, clientSecret: 'GOCSPX-secret' })
  const { flowId, url } = await o.ask('account.start')
  const q = new URL(url).searchParams
  assert.equal(q.get('code_challenge_method'), 'S256')
  assert.equal(q.get('access_type'), 'offline')
  assert.match(q.get('scope'), /auth\/drive$/)
  assert.match(q.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/$/)
  await assert.rejects(o.ask('account.finish', { flowId, redirect: 'http://127.0.0.1:1/?state=other&code=c1' }), /altro accesso/)
  const s = await o.ask('account.finish', { flowId, redirect: `http://127.0.0.1:1/?state=${q.get('state')}&code=c1` })
  assert.deepEqual(s.accounts, [{ id: ACCT, email: 'robin@example.com', name: 'Robin Vale' }])
  assert.equal(o.secrets.get(`token.${ACCT}`), 'rt-1')
  assert.ok(o.posts.some((p) => p.event === 'accounts.changed'))
})

test('lists: the query per view, rows shaped, shared drives; bad input refused', async () => {
  const o = await signedIn()
  const r = await o.ask('files.list', { accountId: ACCT, view: 'mydrive' })
  assert.deepEqual(r.items.map((i) => [i.name, i.kind, i.owner]), [['Clienti', 'folder', null], ['Contratto.pdf', 'pdf', 'Sam Lee']])
  assert.equal(r.next, 'p2')
  const c = calls.find((x) => x.path === '/drive/v3/files')
  assert.equal(c.query.q, "'root' in parents and trashed = false")
  assert.equal(c.auth, 'Bearer at1')
  calls.length = 0
  await o.ask('files.list', { accountId: ACCT, view: 'drives', folder: 'x1', drive: 'd1', pageToken: 'p2' })
  assert.deepEqual([calls[0].query.corpora, calls[0].query.driveId, calls[0].query.pageToken], ['drive', 'd1', 'p2'])
  const d = await o.ask('files.list', { accountId: ACCT, view: 'drives' })
  assert.deepEqual(d.items.map((i) => [i.id, i.kind]), [['d1', 'drive']])
  assert.deepEqual((await o.ask('files.list', { accountId: ACCT, view: 'search', query: '  ' })).items, [])
  await assert.rejects(o.ask('files.list', { accountId: ACCT, view: 'trash' }), (e) => e.code === 'invalid_params')
  await assert.rejects(o.ask('files.list', { accountId: ACCT, view: 'mydrive', folder: "x' or 1" }), (e) => e.code === 'invalid_params')
  await assert.rejects(o.ask('files.list', { accountId: 'google:other@example.com', view: 'mydrive' }), (e) => e.code === 'invalid_params')
})

test('an expired token: one renewal and the call again; Drive API off is said in words', async () => {
  const o = await signedIn()
  google.expired.add('at1')
  const r = await o.ask('files.list', { accountId: ACCT, view: 'recent' })
  assert.equal(r.items.length, 2)
  assert.deepEqual(calls.map((c) => c.path), ['/drive/v3/files', '/token', '/drive/v3/files'])
  google.status['/drive/v3/files'] = { code: 403, reason: 'accessNotConfigured' }
  await assert.rejects(o.ask('files.list', { accountId: ACCT, view: 'recent' }), /Google Drive API non è attiva/)
})

test('preview: Drive thumbnail at a bigger size, as a data address', async () => {
  const o = await signedIn()
  const t = await o.ask('file.thumb', { accountId: ACCT, id: 'f2' })
  assert.match(t.src, /^data:image\/png;base64,/)
  assert.ok(calls.some((c) => c.host === 'lh3.googleusercontent.com' && c.path.endsWith('=s800') && c.auth))
})

test('download: the file to Download, never over one there; a Google doc as PDF; too big refused', async () => {
  const o = await signedIn()
  const a = await o.ask('file.download', { accountId: ACCT, id: 'f2' })
  const b = await o.ask('file.download', { accountId: ACCT, id: 'f2' })
  assert.deepEqual([a.name, b.name], ['Contratto.pdf', 'Contratto (2).pdf'])
  assert.deepEqual([...(await readFile(join(downloadsAt, 'Contratto.pdf')))], [1, 2, 3, 4])
  const g = await o.ask('file.download', { accountId: ACCT, id: 'g1' })
  assert.equal(g.name, 'Piano.pdf')
  assert.equal(calls.find((c) => c.path.endsWith('/g1/export')).query.mimeType, 'application/pdf')
  await assert.rejects(o.ask('file.download', { accountId: ACCT, id: 'big' }), /troppo grande/)
  assert.deepEqual((await readdir(downloadsAt)).sort(), ['Contratto (2).pdf', 'Contratto.pdf', 'Piano.pdf'])
  await rm(downloadsAt, { recursive: true, force: true })
})

test('copy: a link as text; a file on the clipboard (macOS only)', async () => {
  const o = await signedIn()
  await o.ask('text.copy', { text: 'https://drive.google.com/file/d/f2/view' })
  assert.equal(clips[0].text, 'https://drive.google.com/file/d/f2/view')
  if (process.platform === 'darwin') {
    const r = await o.ask('file.copy', { accountId: ACCT, id: 'f2' })
    assert.equal(r.name, 'Contratto.pdf')
    assert.equal(clips[1].files[0].data.length, 4)
  } else await assert.rejects(o.ask('file.copy', { accountId: ACCT, id: 'f2' }), /solo su macOS/)
})

test('new folder: in the folder asked, a name required', async () => {
  const o = await signedIn()
  const f = await o.ask('folder.create', { accountId: ACCT, parent: 'root', name: ' Preventivi ' })
  assert.equal(f.folder, true)
  const c = calls.find((x) => x.method === 'POST')
  assert.deepEqual(JSON.parse(c.body), { name: 'Preventivi', mimeType: 'application/vnd.google-apps.folder', parents: ['root'] })
  await assert.rejects(o.ask('folder.create', { accountId: ACCT, parent: 'root', name: '  ' }), (e) => e.code === 'invalid_params')
})

const waitFor = async (o, event) => {
  for (let i = 0; i < 200; i++) {
    const p = o.posts.find((x) => x.event === event)
    if (p) return p.payload
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('no ' + event)
}

test('upload, small: pieces in order, then one multipart request; the panel hears upload.done', async () => {
  const o = await signedIn()
  const { uploadId } = await o.ask('upload.start', { accountId: ACCT, parent: 'f1', name: 'nota.txt', mime: 'text/plain', size: 5 })
  await assert.rejects(o.ask('upload.part', { uploadId, index: 1, data: 'aGk=' }), /in ordine/)
  await o.ask('upload.part', { uploadId, index: 0, data: Buffer.from('ciao!').toString('base64') })
  await o.ask('upload.finish', { uploadId })
  const done = await waitFor(o, 'upload.done')
  assert.equal(done.item.name, 'nota.txt')
  const c = calls.find((x) => x.query.uploadType === 'multipart')
  assert.match(c.headers['Content-Type'], /^multipart\/related; boundary=/)
  assert.match(Buffer.from(c.body).toString(), /"parents":\["f1"\]/)
  await assert.rejects(o.ask('upload.start', { accountId: ACCT, parent: 'f1', name: 'x', size: 300 * 1048576 }), /200 MB/)
})

test('upload, big: a resumable session in 8 MB pieces; 308 means go on', async () => {
  const o = await signedIn()
  const size = 9 * 1048576
  const { uploadId } = await o.ask('upload.start', { accountId: ACCT, parent: 'root', name: 'grande.bin', size })
  const piece = Buffer.alloc(1048576, 7).toString('base64')
  for (let i = 0; i < 9; i++) await o.ask('upload.part', { uploadId, index: i, data: piece })
  await o.ask('upload.finish', { uploadId })
  const done = await waitFor(o, 'upload.done')
  assert.equal(done.error, undefined)
  assert.equal(done.item.size, size)
  assert.deepEqual(google.uploaded.map((u) => u.range), ['bytes 0-8388607/9437184', 'bytes 8388608-9437183/9437184'])
  assert.ok(o.posts.some((p) => p.event === 'upload.progress' && p.payload.uploadId === uploadId))
})

test('remove: the access goes at Google and from the keychain', async () => {
  const o = await signedIn()
  const s = await o.ask('account.remove', { accountId: ACCT })
  assert.deepEqual(s.accounts, [])
  assert.equal(o.secrets.get(`token.${ACCT}`), undefined)
  assert.ok(calls.some((c) => c.path === '/revoke'))
})

test('the plugin has no delete, move or rename', async () => {
  const src = await readFile(new URL('../src/worker.ts', import.meta.url), 'utf8')
  assert.ok(!/method: 'DELETE'|method: 'PATCH'|\/trash|addParents|removeParents/.test(src))
})
