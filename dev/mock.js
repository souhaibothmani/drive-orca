// Stand-in for Orca's frame shell and the plugin worker, for dev/check.mjs only (never shipped:
// the manifest's panel entry is panel/index.html). `#setup` starts with nothing set up.
// Every name, file and address here is invented.
const now = Date.now()
const DAY = 86_400_000
const fresh = location.hash === '#setup'
let setup = fresh
  ? { hasApp: false, clientId: null, canStore: true, accounts: [], canCopyFiles: true }
  : {
      hasApp: true,
      clientId: '123456-abc.apps.googleusercontent.com',
      canStore: true,
      canCopyFiles: true,
      accounts: [
        { id: 'google:robin@example.com', email: 'robin@example.com', name: 'Robin Vale' },
        { id: 'google:studio@example.org', email: 'studio@example.org', name: 'Studio Nord' }
      ]
    }
let n = 0
const file = (name, kind, mime, x = {}) => ({
  id: `f${++n}`,
  name,
  mime,
  kind,
  folder: kind === 'folder' || kind === 'drive',
  target: null,
  size: kind === 'folder' || /google-apps/.test(mime) ? null : 1000 + n * 52_345,
  modified: now - n * 7 * 3_600_000,
  owner: null,
  shared: false,
  starred: false,
  webUrl: `https://drive.google.com/file/d/f${n}/view`,
  thumb: kind === 'image' || kind === 'pdf' || kind === 'slides',
  drive: null,
  mine: !x.owner,
  act: kind === 'folder' || kind === 'drive' ? null : { verb: ['opened', 'modified', 'uploaded', 'created'][n % 4], at: now - n * 3_600_000 },
  ...x
})
const FOLDER = 'application/vnd.google-apps.folder'
const root = [
  file('Clienti', 'folder', FOLDER),
  file('Fatture 2026', 'folder', FOLDER, { starred: true }),
  file('Progetto Nord', 'folder', FOLDER, { shared: true, owner: 'Sam Lee' }),
  file('Piano marketing Q1', 'doc', 'application/vnd.google-apps.document'),
  file('Budget 2027', 'sheet', 'application/vnd.google-apps.spreadsheet', { shared: true }),
  file('Presentazione Nord', 'slides', 'application/vnd.google-apps.presentation'),
  file('Contratto firmato.pdf', 'pdf', 'application/pdf'),
  file('Logo studio.png', 'image', 'image/png'),
  file('Call registrata.mp4', 'video', 'video/mp4'),
  file('Archivio vecchio.zip', 'archive', 'application/zip')
]
const children = {
  f1: [file('Acme', 'folder', FOLDER), file('Brief Acme.docx', 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')],
  f2: [file('Fattura 001.pdf', 'pdf', 'application/pdf'), file('Fattura 002.pdf', 'pdf', 'application/pdf')]
}
const shared = [file('Listino partner.xlsx', 'sheet', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { owner: 'Sam Lee', shared: true })]
const drives = [file('Team Vendite', 'drive', FOLDER, { drive: 'd1', id: 'd1' })]
const contracts = file('Contratti team', 'folder', FOLDER, { drive: 'd1' })
children.d1 = [file('Script call', 'doc', 'application/vnd.google-apps.document', { drive: 'd1' })]
const all = () => [...root, ...Object.values(children).flat(), ...shared]
let uploads = {}
const fail = (code, message) => Object.assign(new Error(message), { code })
const handlers = {}
const emit = (e, payload) => (handlers[e] || []).forEach((fn) => fn(payload))
const job = (result) => {
  const jobId = 'j' + ++n
  setTimeout(() => emit('job.done', { jobId, ...result }), 150)
  return { jobId }
}
const answers = {
  'setup.get': () => setup,
  'app.save': ({ clientId, clientSecret }) => {
    if (!/\.apps\.googleusercontent\.com$/.test(clientId || '')) throw fail('invalid_params', "L'ID client finisce con .apps.googleusercontent.com: incollalo intero.")
    if (!clientSecret) throw fail('invalid_params', 'Incolla anche il client secret.')
    setup = { ...setup, hasApp: true, clientId }
    return setup
  },
  'account.start': () => ({ flowId: 'fl1', url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x', pasted: false }),
  'account.finish': ({ redirect }) => {
    if (!/code=/.test(redirect || '')) throw fail('invalid_params', "L'indirizzo non ha il codice.")
    setup = { ...setup, accounts: [...setup.accounts, { id: 'google:robin@example.com', email: 'robin@example.com', name: 'Robin Vale' }] }
    return setup
  },
  'account.remove': ({ accountId }) => {
    setup = { ...setup, accounts: setup.accounts.filter((a) => a.id !== accountId) }
    return setup
  },
  'files.list': ({ view, folder, query, pageToken }) => {
    let items
    if (folder) items = children[folder] ?? []
    else if (view === 'home') items = all().filter((f) => !f.folder && f.act).sort((a, b) => b.act.at - a.act.at)
    else if (view === 'mydrive') items = root
    else if (view === 'recent') items = all().filter((f) => !f.folder).slice(0, 6)
    else if (view === 'shared') items = shared
    else if (view === 'starred') items = all().filter((f) => f.starred)
    else if (view === 'drives') items = drives
    else if (view === 'search') items = all().filter((f) => f.name.toLowerCase().includes((query || '').toLowerCase()))
    else items = []
    // Il mio Drive has a second page.
    if (view === 'mydrive' && !folder && !pageToken) return { items, next: 'p2', loadedAt: now }
    if (pageToken === 'p2') return { items: [file('Note sparse.txt', 'text', 'text/plain')], next: null, loadedAt: now }
    return { items, next: null, loadedAt: now }
  },
  'folders.suggested': () => ({ items: [root.find((f) => f.name === 'Clienti'), root.find((f) => f.name === 'Progetto Nord'), children.f1[0], contracts] }),
  'file.get': ({ id }) => {
    const f = all().find((x) => x.id === id) ?? drives.find((x) => x.id === id)
    if (!f) throw fail('invalid_params', 'Questo file non c’è più.')
    const exportAs = f.kind === 'sheet' && /google-apps/.test(f.mime) ? { mime: 'xlsx', ext: 'xlsx' } : /google-apps\.(document|presentation)/.test(f.mime) ? { mime: 'application/pdf', ext: 'pdf' } : null
    return { ...f, created: f.modified - 30 * DAY, modifiedBy: 'tu', description: f.kind === 'pdf' ? 'Versione firmata dalle due parti.' : null, exportAs, canAdd: f.folder }
  },
  'file.thumb': () => ({
    src: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#2a3b55"/><text x="160" y="108" font-size="22" text-anchor="middle" fill="#cfe0ff" font-family="sans-serif">Anteprima</text></svg>')
  }),
  // Downloads and copies run in the background: a job id now, job.done a moment later.
  'file.download': ({ id }) => job({ name: (all().find((x) => x.id === id)?.name ?? 'file') + (/google-apps/.test(all().find((x) => x.id === id)?.mime ?? '') ? '.pdf' : ''), folder: 'Download' }),
  'file.copy': ({ id }) => job({ name: all().find((x) => x.id === id)?.name ?? 'file' }),
  'text.copy': ({ text }) => ((window.__copied = text), { ok: true }),
  'folder.create': ({ parent, name }) => {
    const f = file(name, 'folder', FOLDER)
    if (parent === 'root') root.unshift(f)
    else (children[parent] ||= []).unshift(f)
    return f
  },
  'upload.start': ({ name, size, parent }) => {
    const uploadId = 'u' + ++n
    uploads[uploadId] = { name, size, parent, got: 0 }
    return { uploadId }
  },
  'upload.part': ({ uploadId, data }) => {
    uploads[uploadId].got += atob(data).length
    return { ok: true }
  },
  'upload.cancel': () => ({ ok: true }),
  'upload.finish': ({ uploadId }) => {
    const u = uploads[uploadId]
    setTimeout(() => {
      if (/errore/.test(u.name)) return emit('upload.done', { uploadId, error: 'Google Drive ha risposto 500.' })
      const f = file(u.name, 'file', 'application/octet-stream', { size: u.size })
      if (u.parent === 'root') root.push(f)
      else (children[u.parent] ||= []).push(f)
      emit('upload.done', { uploadId, item: f })
    }, 120)
    return { ok: true }
  }
}
window.__calls = []
window.orca = {
  plugin: {
    request: async (name, input) => {
      window.__calls.push({ name, input: structuredClone(input ?? null) })
      await new Promise((r) => setTimeout(r, 20))
      if (!answers[name]) throw fail('unknown_method', name)
      return structuredClone(await answers[name](input ?? {}))
    },
    on: (e, fn) => ((handlers[e] ||= []).push(fn), { dispose() {} })
  },
  storage: {
    get: async (k) => JSON.parse(sessionStorage.getItem('orca.' + k) ?? 'null'),
    set: async (k, v) => sessionStorage.setItem('orca.' + k, JSON.stringify(v)),
    delete: async (k) => sessionStorage.removeItem('orca.' + k)
  },
  shell: { openExternal: async (url) => ((window.__opened = (window.__opened || []).concat([url])), { opened: true }) }
}
window.__emit = emit
