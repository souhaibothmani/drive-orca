// The Drive panel: plain DOM in Orca's sandboxed frame. It talks only to the plugin's own worker
// (`orca.plugin.request`), which is the part that reads Google Drive.
// Screens: set-up (the OAuth app, an account) -> the list (tabs, folders, search), and the sheet
// of a file that slides over it. Files dropped anywhere on the panel are uploaded.
import { flushKeptNow, keep, kept, loadKept } from './keep.js'
import * as L from './logic.js'
import { CONSOLE_URL, STEPS, claudePrompt } from './setup.js'

// ---------- icons (Lucide paths) ----------

const ICONS = {
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  star: '<path d="M11.5 2.3a.5.5 0 0 1 1 0l2.3 4.7a2 2 0 0 0 1.5 1.1l5.2.8a.5.5 0 0 1 .3.9l-3.8 3.7a2 2 0 0 0-.6 1.8l.9 5.2a.5.5 0 0 1-.8.5l-4.6-2.4a2 2 0 0 0-2 0l-4.6 2.4a.5.5 0 0 1-.8-.5l.9-5.2a2 2 0 0 0-.6-1.8L2.4 9.8a.5.5 0 0 1 .3-.9l5.2-.8a2 2 0 0 0 1.5-1.1z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  drive: '<path d="M22 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M6 16h.01"/><path d="M10 16h.01"/>',
  doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  sheet: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/>',
  slides: '<path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  video: '<path d="m16 13 5.22 3.48a.5.5 0 0 0 .78-.42V7.87a.5.5 0 0 0-.76-.43L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>'
}
const KIND_ICON = { folder: 'folder', drive: 'drive', doc: 'doc', sheet: 'sheet', slides: 'slides', form: 'doc', drawing: 'image', pdf: 'doc', image: 'image', video: 'video', audio: 'audio', archive: 'archive', text: 'doc', file: 'file' }

function icon(name, size = 16) {
  const span = document.createElement('span')
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`
  return span.firstChild
}

/** h('div', { class, onclick, ...attrs }, ...children) */
function h(tag, props, ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'value') el.value = v
    else if (k === 'disabled') el.disabled = true
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue
    el.append(c instanceof Node ? c : document.createTextNode(String(c)))
  }
  return el
}

// ---------- state ----------

const request = (name, input, options) => orca.plugin.request(name, input === undefined ? {} : JSON.parse(JSON.stringify(input)), options)

const S = {
  setup: null,
  setupError: null,
  /** The sign-in under way: { flowId, url, pasted, error, busy }. */
  flow: null,
  settings: false,
  list: null,
  listKey: '',
  listError: null,
  loading: false,
  loadingMore: false,
  sheet: null,
  sheetError: null,
  thumb: null,
  busy: '',
  newFolder: null,
  /** Files on their way up: { id, name, size, sent, state: 'sending'|'drive'|'done'|'error', error, parent }. */
  uploads: [],
  dragging: false,
  search: ''
}

const accounts = () => S.setup?.accounts ?? []
/** The account shown: the one kept, else the first. */
function account() {
  const list = accounts()
  return list.find((a) => a.id === kept('account')) ?? list[0] ?? null
}
const nav = () => L.checkNav(kept('nav'))
function setNav(n) {
  keep('nav', n)
  S.sheet = null
  S.newFolder = null
  void loadList()
}

const why = (e) => e?.message || 'errore sconosciuto'

function toast(text) {
  // One at a time: a new one takes the place of the last.
  document.querySelectorAll('.toast').forEach((t) => t.remove())
  const t = h('div', { class: 'toast', role: 'status' }, text)
  document.body.append(t)
  setTimeout(() => t.remove(), 3500)
}

function openUrl(url) {
  if (!/^https:\/\//i.test(url || '')) return
  Promise.resolve(orca.shell?.openExternal(url))
    .then((r) => {
      if (r && r.opened === false && r.reason !== 'cancelled') toast('Il link non si è aperto: clicca di nuovo.')
    })
    .catch(() => toast('Il link non si è aperto: clicca di nuovo.'))
}

// ---------- loading ----------

async function loadSetup() {
  try {
    S.setup = await request('setup.get')
    S.setupError = null
  } catch (e) {
    S.setupError = why(e)
  }
}

const listKeyOf = (a, n, q) => JSON.stringify([a?.id, n.view, L.openFolder(n)?.id ?? null, n.view === 'search' ? q : ''])

let listAsk = 0
async function loadList(more = false) {
  const a = account()
  if (!a) return render()
  const n = nav()
  const folder = L.openFolder(n)
  const key = listKeyOf(a, n, S.search)
  if (more && (S.listKey !== key || !S.list?.next)) return
  const ask = ++listAsk
  if (!more && S.listKey !== key) S.list = null
  S.listKey = key
  if (more) S.loadingMore = true
  else S.loading = true
  render()
  try {
    const r = await request('files.list', {
      accountId: a.id,
      view: n.view,
      folder: folder?.id ?? null,
      drive: folder?.drive ?? null,
      findDrive: folder?.find === true,
      query: n.view === 'search' ? S.search : null,
      pageToken: more ? S.list.next : null
    })
    if (ask !== listAsk) return
    S.list = more ? { ...r, items: [...S.list.items, ...r.items] } : r
    S.listError = null
  } catch (e) {
    if (ask !== listAsk) return
    S.listError = why(e)
  } finally {
    if (ask === listAsk) S.loading = S.loadingMore = false
  }
  render()
}

let sheetAsk = 0
async function openSheet(item) {
  const a = account()
  const ask = ++sheetAsk
  S.sheet = { ...item, partial: true }
  S.sheetError = null
  S.thumb = null
  render()
  try {
    const d = await request('file.get', { accountId: a.id, id: item.target ?? item.id })
    if (ask !== sheetAsk) return
    S.sheet = d
  } catch (e) {
    if (ask !== sheetAsk) return
    S.sheetError = why(e)
  }
  render()
  if (S.sheet?.thumb || item.thumb) {
    try {
      const t = await request('file.thumb', { accountId: a.id, id: item.target ?? item.id })
      if (ask !== sheetAsk) return
      S.thumb = t.src
      render()
    } catch {}
  }
}

function closeSheet() {
  sheetAsk++
  S.sheet = null
  S.thumb = null
  render()
}

// ---------- actions ----------

async function act(label, work) {
  if (S.busy) return
  S.busy = label
  render()
  try {
    await work()
  } catch (e) {
    toast(why(e))
  } finally {
    S.busy = ''
    render()
  }
}

const fileId = (f) => f.target ?? f.id

/** A download or a copy runs in the worker as long as it needs; it says `job.done` at the end. */
const jobWaiters = new Map()
orca.plugin.on('job.done', (p) => {
  const w = jobWaiters.get(p?.jobId)
  if (w) {
    jobWaiters.delete(p.jobId)
    w(p)
  }
})
/** The worker's own limit for a job (30 min), and a minute more. */
const JOB_WAIT_MS = 31 * 60_000
async function runJob(name, f) {
  const { jobId } = await request(name, { accountId: account().id, id: fileId(f) })
  let timer = null
  // A worker that started again never says it: after its own limit, the panel stops waiting.
  const r = await new Promise((resolve) => {
    jobWaiters.set(jobId, resolve)
    timer = setTimeout(() => {
      jobWaiters.delete(jobId)
      resolve({ error: name === 'file.download' ? 'Nessuna risposta: guarda in Download prima di riprovare.' : 'Nessuna risposta: riprova.' })
    }, JOB_WAIT_MS)
  })
  clearTimeout(timer)
  if (r.error) throw new Error(r.error)
  return r
}

/** Files being downloaded (their ids): a download blocks nothing else, and may take long. */
const downloading = new Set()
// It keeps going with the sheet closed: its end says so wherever the panel is.
async function download(f) {
  const id = fileId(f)
  if (downloading.has(id)) return
  downloading.add(id)
  toast(`Scarico ${f.name}…`)
  render()
  try {
    const r = await runJob('file.download', f)
    toast(`Salvato in ${r.folder}: ${r.name}`)
  } catch (e) {
    toast(why(e))
  } finally {
    downloading.delete(id)
    render()
  }
}

const copyFile = (f) =>
  act('copy', async () => {
    const r = await runJob('file.copy', f)
    toast(`Copiato negli appunti: ${r.name}. Incollalo in Orca, nel Finder o in una chat.`)
  })

const copyLink = (f) =>
  act('link', async () => {
    await request('text.copy', { text: f.webUrl })
    toast('Link copiato.')
  })

async function copyPrompt(text) {
  try {
    await request('text.copy', { text })
    toast('Prompt copiato: incollalo in Claude in Chrome.')
  } catch (e) {
    toast(why(e))
  }
}

async function createFolder(name) {
  const target = L.newFolderParent(nav())
  if (!target) return
  try {
    await request('folder.create', { accountId: account().id, parent: target.parent, name })
    S.newFolder = null
    toast(`Cartella "${name}" creata in ${target.name}.`)
    void loadList()
  } catch (e) {
    S.newFolder = { name, error: why(e) }
    render()
  }
}

// ---------- uploads ----------

function bytesToBase64(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Waits for the worker's `upload.done` of one upload. */
const doneWaiters = new Map()
orca.plugin.on('upload.done', (p) => {
  const w = doneWaiters.get(p?.uploadId)
  if (w) {
    doneWaiters.delete(p.uploadId)
    w(p)
  }
})
orca.plugin.on('upload.progress', (p) => {
  const u = S.uploads.find((x) => x.uploadId === p?.uploadId)
  if (u) {
    u.drive = L.percent(p.at, p.size)
    render()
  }
})

let uploading = Promise.resolve()

/** Files dropped or picked, to `target` ({ parent, name }), one after the other. */
function uploadFiles(files, target) {
  const a = account()
  if (!a) return
  for (const file of files) {
    const u = { id: Math.random().toString(36).slice(2), name: file.name || 'file', size: file.size, sent: 0, state: 'waiting', error: null, target, accountId: a.id }
    if (file.size > L.UPLOAD_MAX) {
      u.state = 'error'
      u.error = `oltre ${L.UPLOAD_MAX / 1048576} MB`
    }
    S.uploads.push(u)
    if (u.state === 'error') continue
    uploading = uploading.then(() => uploadOne(u, file))
  }
  render()
}

async function uploadOne(u, file) {
  u.state = 'sending'
  render()
  let uploadId = null
  let timer = null
  try {
    // A folder dropped from the Finder reads as an empty "file" that cannot be read.
    const bytes = new Uint8Array(await file.arrayBuffer().catch(() => {
      throw new Error('non si legge (le cartelle non si caricano: trascina i file che ha dentro)')
    }))
    ;({ uploadId } = await request('upload.start', { accountId: u.accountId, parent: u.target.parent, name: u.name, mime: file.type || 'application/octet-stream', size: bytes.length }))
    u.uploadId = uploadId
    for (let i = 0, n = 0; i < bytes.length; i += L.CHUNK_BYTES, n++) {
      await request('upload.part', { uploadId, index: n, data: bytesToBase64(bytes.subarray(i, i + L.CHUNK_BYTES)) })
      u.sent = Math.min(bytes.length, i + L.CHUNK_BYTES)
      render()
    }
    // The worker says when Drive has it. A worker that started again never will: after a while
    // the line says to look in the folder before uploading again.
    const done = new Promise((resolve) => {
      doneWaiters.set(uploadId, resolve)
      timer = setTimeout(() => {
        doneWaiters.delete(uploadId)
        resolve({ error: 'Drive non ha risposto: guarda nella cartella prima di caricarlo di nuovo' })
      }, Math.max(10 * 60_000, (bytes.length / (100 * 1024)) * 1000))
    })
    u.state = 'drive'
    await request('upload.finish', { uploadId })
    render()
    const r = await done
    clearTimeout(timer)
    if (r.error) throw new Error(r.error)
    u.state = 'done'
    // The folder on screen is where it went: show it there.
    const open = L.openFolder(nav())
    if ((open?.id ?? (nav().view === 'mydrive' ? 'root' : null)) === u.target.parent && account()?.id === u.accountId) void loadList()
  } catch (e) {
    clearTimeout(timer)
    if (uploadId) doneWaiters.delete(uploadId)
    if (uploadId && u.state === 'sending') void request('upload.cancel', { uploadId }).catch(() => undefined)
    u.state = 'error'
    u.error = why(e)
  }
  render()
}

function clearUploads() {
  S.uploads = S.uploads.filter((u) => u.state === 'waiting' || u.state === 'sending' || u.state === 'drive')
  render()
}

// Files dragged over the panel: the whole panel takes them; a folder row takes them into itself.
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files')
/** Files can go up from here: an account, and the list on screen (not the set-up). */
const canDrop = () => !!account() && !!S.setup?.hasApp && !S.settings
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return
  // Always taken: a file let go on the frame must never open it in the frame.
  e.preventDefault()
  if (!canDrop()) {
    e.dataTransfer.dropEffect = 'none'
    return
  }
  e.dataTransfer.dropEffect = 'copy'
  const row = e.target.closest?.('.row.folder')
  root.querySelectorAll('.row.drop-on').forEach((r) => r !== row && r.classList.remove('drop-on'))
  row?.classList.add('drop-on')
  if (!S.dragging) {
    S.dragging = true
    // The bar takes the toast's place at the bottom.
    document.querySelectorAll('.toast').forEach((t) => t.remove())
    render()
  }
})
document.addEventListener('dragleave', (e) => {
  // Out of the window (no element under the pointer): the overlay goes.
  if (e.relatedTarget === null && S.dragging) {
    S.dragging = false
    render()
  }
})
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  S.dragging = false
  const el = e.target.closest?.('.row.folder')
  const row = el ? S.list?.items.find((i) => i.id === el.dataset.id) : null
  const files = [...(e.dataTransfer.files ?? [])]
  if (files.length && canDrop()) uploadFiles(files, L.dropTarget(nav(), row))
  else render()
})

// ---------- sign-in ----------

async function saveApp(form) {
  const clientId = form.querySelector('#client-id').value
  const clientSecret = form.querySelector('#client-secret').value
  try {
    S.setup = await request('app.save', { clientId, clientSecret })
    S.setupError = null
  } catch (e) {
    S.setupError = why(e)
  }
  render()
}

async function startSignIn() {
  try {
    const r = await request('account.start')
    S.flow = { ...r, error: null, busy: false }
    openUrl(r.url)
  } catch (e) {
    S.flow = { error: why(e) }
  }
  render()
}

async function pasteRedirect(value) {
  if (!S.flow?.flowId) return
  S.flow.busy = true
  render()
  try {
    S.setup = await request('account.finish', { flowId: S.flow.flowId, redirect: value })
    S.flow = null
    S.settings = false
    void loadList()
  } catch (e) {
    if (S.flow) {
      S.flow.error = why(e)
      S.flow.busy = false
    }
  }
  render()
}

orca.plugin.on('account.flow', (p) => {
  if (S.flow?.flowId !== p?.flowId) return
  if (p.ok) {
    S.flow = null
    S.settings = false
  } else S.flow = { ...S.flow, error: p.error }
  void loadSetup().then(() => {
    render()
    void loadList()
  })
})
orca.plugin.on('accounts.changed', () => void loadSetup().then(() => (render(), loadList())))

async function removeAccount(a) {
  try {
    S.setup = await request('account.remove', { accountId: a.id })
    if (kept('account') === a.id) keep('account', undefined)
    S.list = null
    S.listKey = ''
    void loadList()
  } catch (e) {
    toast(why(e))
  }
  render()
}

// ---------- screens ----------

const root = document.getElementById('root')

function render() {
  const listScroll = root.querySelector('#list')?.scrollTop ?? 0
  const focused = document.activeElement?.id
  const caret = document.activeElement?.selectionStart
  root.replaceChildren()
  if (!S.setup) {
    root.append(h('div', { class: 'screen' }, S.setupError ? h('p', { class: 'error' }, S.setupError) : h('p', { class: 'muted center' }, 'Carico…')))
    return
  }
  if (!S.setup.hasApp || !accounts().length || S.settings) root.append(setupScreen())
  else root.append(mainScreen())
  if (S.dragging) root.append(dropOverlay())
  const list = root.querySelector('#list')
  if (list) list.scrollTop = listScroll
  // The search box and the folder name keep the keyboard across a draw.
  if (focused && ['search', 'folder-name', 'client-id', 'client-secret', 'redirect'].includes(focused)) {
    const el = document.getElementById(focused)
    el?.focus({ preventScroll: true })
    if (el && caret != null && el.setSelectionRange) el.setSelectionRange(caret, caret)
  }
}

function setupScreen() {
  const s = S.setup
  const screen = h('div', { class: 'screen setup' })
  screen.append(
    h(
      'div',
      { class: 'head' },
      S.settings && s.hasApp && accounts().length ? h('button', { class: 'iconbtn', 'aria-label': 'Indietro', title: 'Indietro', onclick: () => ((S.settings = false), render()) }, icon('back')) : null,
      h('div', { class: 'grow t' }, 'Drive'),
      null
    )
  )
  if (!s.canStore) screen.append(h('p', { class: 'error' }, 'Orca non può custodire i segreti su questo computer (manca il portachiavi del sistema): il plugin non può collegarsi.'))
  // 1. The OAuth app.
  const app = h('section', { class: 'sec' }, h('h3', null, '1. App OAuth di Google'))
  if (s.hasApp && !S.editApp) {
    app.append(
      h('p', { class: 'muted' }, 'Salvata: ', h('span', { class: 'mono' }, s.clientId)),
      h('button', { class: 'link', onclick: () => ((S.editApp = true), render()) }, 'Cambia')
    )
  } else {
    const prompt = claudePrompt()
    app.append(
      h(
        'div',
        { class: 'claude' },
        h('b', null, 'Lascia fare a Claude'),
        h('p', null, 'Serve solo un account Google. Apri la console in Chrome, apri Claude in Chrome (l\'estensione del browser) e incolla il prompt. Claude crea da zero il progetto "Orca Drive", attiva la Drive API, prepara l\'accesso e ti dà ID client e secret da incollare qui sotto.'),
        h(
          'div',
          { class: 'row-btns' },
          h('button', { class: 'btn', onclick: () => copyPrompt(prompt) }, icon('copy', 14), 'Copia il prompt'),
          h('button', { class: 'chip', onclick: () => openUrl(CONSOLE_URL) }, icon('external', 13), 'Apri la console')
        ),
        h('details', null, h('summary', null, 'Mostra il prompt'), h('pre', { class: 'prompt' }, prompt))
      ),
      h('details', { class: 'by-hand' }, h('summary', null, 'Oppure a mano'), h('ol', { class: 'steps' }, STEPS.map((t) => h('li', null, t))))
    )
    const form = h(
      'form',
      { class: 'form', onsubmit: (e) => (e.preventDefault(), (S.editApp = false), saveApp(e.target)) },
      h('label', { for: 'client-id' }, 'ID client'),
      h('input', { id: 'client-id', autocomplete: 'off', spellcheck: 'false', placeholder: '…apps.googleusercontent.com', value: s.clientId ?? '' }),
      h('label', { for: 'client-secret' }, 'Client secret'),
      h('input', { id: 'client-secret', type: 'password', autocomplete: 'off', placeholder: 'GOCSPX-…' }),
      h('button', { class: 'btn', type: 'submit', disabled: !s.canStore }, 'Salva')
    )
    app.append(form)
  }
  if (S.setupError) app.append(h('p', { class: 'error', role: 'alert' }, S.setupError))
  screen.append(app)
  // 2. The accounts.
  const acc = h('section', { class: 'sec' }, h('h3', null, '2. Account Google'))
  for (const a of accounts())
    acc.append(
      h(
        'div',
        { class: 'acct' },
        h('span', { class: 'avatar' }, (a.name || a.email).slice(0, 1).toUpperCase()),
        h('span', { class: 'grow' }, h('b', null, a.name || a.email), a.name ? h('small', null, a.email) : null),
        h('button', { class: 'link danger', onclick: () => removeAccount(a), 'aria-label': `Togli ${a.email}` }, 'Togli')
      )
    )
  if (s.hasApp) {
    if (!S.flow?.flowId)
      acc.append(h('button', { class: 'btn', onclick: startSignIn, disabled: !s.canStore }, icon('plus', 14), accounts().length ? 'Aggiungi un altro account' : 'Aggiungi account Google'))
    else {
      acc.append(
        h('p', null, 'Si è aperto il browser: scegli l\'account e dai l\'accesso. Poi torna qui.'),
        h('p', { class: 'muted small' }, 'Se Google dice che l\'app non è verificata: Avanzate, poi Vai a… È la tua app.'),
        h('button', { class: 'link', onclick: () => openUrl(S.flow.url) }, 'Apri di nuovo la pagina di accesso', icon('external', 12)),
        h(
          'form',
          { class: 'form', onsubmit: (e) => (e.preventDefault(), pasteRedirect(e.target.querySelector('#redirect').value)) },
          h('label', { for: 'redirect' }, S.flow.pasted ? 'Incolla qui l\'indirizzo della pagina dove arriva il browser' : 'Se non torna da solo: incolla l\'indirizzo della pagina dove arriva il browser'),
          h('input', { id: 'redirect', autocomplete: 'off', spellcheck: 'false', placeholder: 'http://127.0.0.1:…/?state=…&code=…' }),
          h('div', { class: 'row-btns' }, h('button', { class: 'btn', type: 'submit', disabled: S.flow.busy }, S.flow.busy ? 'Collego…' : 'Collega'), h('button', { class: 'link', type: 'button', onclick: () => ((S.flow = null), render()) }, 'Annulla'))
        )
      )
    }
    if (S.flow?.error) acc.append(h('p', { class: 'error', role: 'alert' }, S.flow.error))
  } else acc.append(h('p', { class: 'muted' }, 'Prima salva l\'app OAuth.'))
  screen.append(acc)
  screen.append(
    h('p', { class: 'muted small' }, 'Il plugin vede, cerca e carica file, e crea cartelle. Non cancella, non sposta e non rinomina niente. ID client, secret e accessi restano nel portachiavi del sistema, su questo computer.')
  )
  return screen
}

function mainScreen() {
  const a = account()
  const n = nav()
  const wrap = h('div', { class: 'device' })
  const screen = h('div', { class: 'screen main' })
  screen.append(header(a), tabs(n), searchBox(n), crumbs(n), toolbar(n))
  const list = h('div', { class: 'list', id: 'list' })
  if (S.listError && !S.loading) list.append(h('p', { class: 'error' }, S.listError))
  const items = S.listKey === listKeyOf(a, n, S.search) ? S.list?.items : null
  if (!items) {
    if (!S.listError || S.loading) list.append(h('p', { class: 'muted center' }, n.view === 'search' && !S.search.trim() ? 'Scrivi cosa cerchi.' : 'Carico…'))
  } else if (!items.length) {
    list.append(h('p', { class: 'muted center' }, emptyText(n)))
  } else {
    const now = Date.now()
    for (const it of items) list.append(row(it, now))
    if (S.list.next)
      list.append(h('button', { class: 'more', onclick: () => loadList(true), disabled: S.loadingMore }, S.loadingMore ? 'Carico…' : 'Carica altri'))
  }
  screen.append(list)
  if (S.uploads.length) screen.append(uploadTray())
  wrap.append(screen)
  if (S.sheet) wrap.append(sheetScreen())
  return wrap
}

function emptyText(n) {
  if (L.openFolder(n)) return 'Cartella vuota. Trascina qui dei file per caricarli.'
  if (n.view === 'search') return 'Nessun file trovato.'
  if (n.view === 'shared') return 'Nessun file condiviso con te.'
  if (n.view === 'starred') return 'Nessun file speciale.'
  if (n.view === 'drives') return 'Nessun drive condiviso.'
  return 'Ancora nessun file.'
}

function header(a) {
  const list = accounts()
  return h(
    'div',
    { class: 'head' },
    h('span', { class: 'logo' }, icon('drive', 18)),
    list.length > 1
      ? h(
          'select',
          {
            class: 'grow acct-pick',
            'aria-label': 'Account',
            onchange: (e) => {
              keep('account', e.target.value)
              S.sheet = null
              void loadList()
            }
          },
          list.map((x) => {
            const o = h('option', { value: x.id }, x.email)
            if (x.id === a.id) o.selected = true
            return o
          })
        )
      : h('div', { class: 'grow' }, h('div', { class: 't' }, 'Drive'), h('div', { class: 'd' }, a.email)),
    h('button', { class: 'iconbtn' + (S.loading ? ' spin' : ''), 'aria-label': 'Aggiorna', title: 'Aggiorna', onclick: () => loadList() }, icon('refresh')),
    h('button', { class: 'iconbtn', 'aria-label': 'Impostazioni e account', title: 'Impostazioni e account', onclick: () => ((S.settings = true), render()) }, icon('settings'))
  )
}

function tabs(n) {
  return h(
    'div',
    { class: 'tabs', role: 'tablist' },
    L.VIEWS.map((v) =>
      h(
        'button',
        { class: 'tab' + (n.view === v.key ? ' on' : ''), role: 'tab', 'aria-selected': n.view === v.key ? 'true' : 'false', onclick: () => ((S.search = ''), setNav(L.home(v.key))) },
        v.label
      )
    )
  )
}

let searchTimer = null
function searchBox(n) {
  const input = h('input', {
    id: 'search',
    type: 'search',
    placeholder: 'Cerca in Drive',
    'aria-label': 'Cerca in Drive',
    value: S.search,
    oninput: (e) => {
      S.search = e.target.value
      clearTimeout(searchTimer)
      // After the last key: one search, not one per letter.
      searchTimer = setTimeout(() => {
        if (S.search.trim()) setNav({ view: 'search', path: [] })
        else if (nav().view === 'search') setNav(L.home())
      }, 400)
    },
    onkeydown: (e) => {
      if (e.key === 'Escape' && S.search) {
        S.search = ''
        setNav(L.home())
      }
    }
  })
  return h('div', { class: 'search' }, icon('search', 14), input, S.search ? h('button', { class: 'iconbtn small', 'aria-label': 'Cancella la ricerca', onclick: () => ((S.search = ''), setNav(L.home())) }, icon('x', 12)) : null)
}

function crumbs(n) {
  if (!n.path.length) return h('div', { class: 'crumbs' }, h('span', { class: 'here' }, L.VIEW_NAME[n.view]))
  const parts = [h('button', { class: 'crumb', onclick: () => setNav(L.upTo(n, -1)) }, L.VIEW_NAME[n.view])]
  n.path.forEach((c, i) => {
    parts.push(h('span', { class: 'sep', 'aria-hidden': 'true' }, '›'))
    parts.push(i === n.path.length - 1 ? h('span', { class: 'here', title: c.name }, c.name) : h('button', { class: 'crumb', title: c.name, onclick: () => setNav(L.upTo(n, i)) }, c.name))
  })
  return h('nav', { class: 'crumbs', 'aria-label': 'Percorso' }, parts)
}

function toolbar(n) {
  const target = L.dropTarget(n, null)
  const folderParent = L.newFolderParent(n)
  const picker = h('input', {
    type: 'file',
    multiple: true,
    class: 'hidden',
    onchange: (e) => {
      const files = [...e.target.files]
      if (files.length) uploadFiles(files, target)
    }
  })
  const bar = h(
    'div',
    { class: 'toolbar' },
    h('button', { class: 'chip', onclick: () => picker.click(), title: `Carica in ${target.name}` }, icon('upload', 13), 'Carica'),
    folderParent ? h('button', { class: 'chip', onclick: () => ((S.newFolder = { name: '', error: null }), render(), document.getElementById('folder-name')?.focus()) }, icon('plus', 13), 'Nuova cartella') : null,
    h('span', { class: 'hint' }, `o trascina qui i file · in ${target.name}`),
    picker
  )
  if (!S.newFolder || !folderParent) return bar
  return h(
    'div',
    null,
    bar,
    h(
      'form',
      { class: 'newfolder', onsubmit: (e) => (e.preventDefault(), createFolder(e.target.querySelector('#folder-name').value.trim())) },
      h('input', { id: 'folder-name', placeholder: `Nome della cartella in ${folderParent.name}`, value: S.newFolder.name, autocomplete: 'off', onkeydown: (e) => e.key === 'Escape' && ((S.newFolder = null), render()) }),
      h('button', { class: 'btn small', type: 'submit' }, 'Crea'),
      h('button', { class: 'link', type: 'button', onclick: () => ((S.newFolder = null), render()) }, 'Annulla'),
      S.newFolder.error ? h('p', { class: 'error' }, S.newFolder.error) : null
    )
  )
}

function row(it, now) {
  return h(
    'button',
    {
      class: `row${it.folder ? ' folder' : ''}`,
      'data-id': it.id,
      title: it.name,
      onclick: () => (it.folder ? setNav(L.enter(nav(), it)) : openSheet(it))
    },
    h('span', { class: `ic k-${it.kind}`, 'aria-label': L.KIND_NAME[it.kind] }, icon(KIND_ICON[it.kind] ?? 'file', 18)),
    h('span', { class: 'nm' }, h('span', { class: 'name' }, it.name), h('small', null, L.rowLine(it, now))),
    it.starred ? h('span', { class: 'flag', 'aria-label': 'Speciale' }, icon('star', 12)) : null,
    it.shared ? h('span', { class: 'flag', 'aria-label': 'Condiviso' }, icon('users', 12)) : null
  )
}

function uploadTray() {
  const running = S.uploads.some((u) => u.state === 'waiting' || u.state === 'sending' || u.state === 'drive')
  return h(
    'div',
    { class: 'tray', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'tray-h' }, h('b', null, running ? 'Caricamento…' : 'Caricati'), running ? null : h('button', { class: 'link', onclick: clearUploads }, 'Chiudi')),
    S.uploads.slice(-6).map((u) =>
      h(
        'div',
        { class: `up ${u.state}` },
        h('span', { class: 'nm' }, u.name, h('small', null, ` in ${u.target.name}`)),
        h(
          'span',
          { class: 'st' },
          u.state === 'waiting'
            ? 'in coda'
            : u.state === 'sending'
              ? `${L.percent(u.sent, u.size)}%`
              : u.state === 'drive'
                ? u.drive
                  ? `a Drive ${u.drive}%`
                  : 'a Drive…'
                : u.state === 'done'
                  ? 'fatto'
                  : `errore: ${u.error}`
        )
      )
    )
  )
}

function dropOverlay() {
  // A bar at the bottom: the rows stay in sight, so a file can go onto a folder of the list.
  return h('div', { class: 'drop' }, icon('upload', 20), h('div', null, h('p', null, 'Rilascia per caricare'), h('small', null, `in ${L.dropTarget(nav(), null).name}, o su una cartella della lista`)))
}

function sheetScreen() {
  const f = S.sheet
  const kv = (label, value) => (value ? h('div', null, h('div', { class: 'l' }, label), h('div', { class: 'v' }, value)) : null)
  const canBytes = !f.folder && (f.size !== null || !!f.exportAs || !/^application\/vnd\.google-apps\./.test(f.mime))
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-label': f.name },
    h(
      'div',
      { class: 'head' },
      h('button', { class: 'iconbtn', id: 'back', 'aria-label': 'Indietro', title: 'Indietro', onclick: closeSheet }, icon('back')),
      h('div', { class: 'grow t', title: f.name }, f.name),
      f.webUrl ? h('button', { class: 'iconbtn', 'aria-label': 'Apri in Drive', title: 'Apri in Drive', onclick: () => openUrl(f.webUrl) }, icon('external')) : null
    ),
    h(
      'div',
      { class: 'screen' },
      h(
        'div',
        { class: 'preview' },
        S.thumb ? h('img', { src: S.thumb, alt: `Anteprima di ${f.name}` }) : h('span', { class: `ic big k-${f.kind}` }, icon(KIND_ICON[f.kind] ?? 'file', 48))
      ),
      S.sheetError ? h('p', { class: 'error' }, S.sheetError) : null,
      h(
        'div',
        { class: 'actions' },
        f.webUrl ? h('button', { class: 'btn', onclick: () => openUrl(f.webUrl) }, icon('external', 14), 'Apri in Drive') : null,
        f.webUrl ? h('button', { class: 'chip', onclick: () => copyLink(f), disabled: !!S.busy }, icon('link', 13), 'Copia link') : null,
        canBytes ? h('button', { class: 'chip', onclick: () => download(f), disabled: downloading.has(fileId(f)) }, icon('download', 13), downloading.has(fileId(f)) ? 'Scarico…' : f.exportAs ? `Scarica (${f.exportAs.ext.toUpperCase()})` : 'Scarica') : null,
        canBytes && S.setup?.canCopyFiles ? h('button', { class: 'chip', onclick: () => copyFile(f), disabled: !!S.busy, title: 'Il file negli appunti: incollalo in Orca, nel Finder o in una chat' }, icon('copy', 13), S.busy === 'copy' ? 'Copio…' : 'Copia file') : null
      ),
      h(
        'div',
        { class: 'kv' },
        kv('Tipo', L.KIND_NAME[f.kind]),
        kv('Dimensione', L.sizeLabel(f.size)),
        kv('Modificato', [L.fullDate(f.modified), f.modifiedBy].filter(Boolean).join(' · ')),
        kv('Creato', L.fullDate(f.created)),
        // Files of a shared drive belong to the drive, not to a person.
        kv('Proprietario', f.drive ? 'Drive condiviso' : (f.owner ?? (f.partial ? null : 'tu'))),
        kv('Descrizione', f.description)
      )
    )
  )
}

// ---------- start ----------

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.sheet && document.activeElement?.id !== 'search') closeSheet()
})
window.addEventListener('pagehide', () => flushKeptNow())

await loadKept()
// A search is not kept: the panel opens on the place before it.
if (nav().view === 'search') keep('nav', L.home())
await loadSetup()
render()
void loadList()
