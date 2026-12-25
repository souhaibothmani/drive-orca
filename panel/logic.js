// What the panel computes without the screen: names of views, sizes and dates in Italian, the
// folder path, which folder a drop goes to. Pure functions: test/logic.test.mjs runs them.

/** The lists, in the order of the tabs. */
export const VIEWS = [
  { key: 'home', label: 'Home' },
  { key: 'mydrive', label: 'Il mio Drive' },
  { key: 'recent', label: 'Recenti' },
  { key: 'shared', label: 'Condivisi' },
  { key: 'starred', label: 'Speciali' },
  { key: 'drives', label: 'Drive condivisi' }
]
export const VIEW_NAME = Object.fromEntries(VIEWS.map((v) => [v.key, v.label]).concat([['search', 'Ricerca']]))

/** Pieces of a file sent to the worker: Orca caps a panel request at 66,560 bytes (base64 adds a third). */
export const CHUNK_BYTES = 45 * 1024
/** The same caps as the worker. */
export const UPLOAD_MAX = 200 * 1024 * 1024

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']

/** "820 B", "14 KB", "3,2 MB", "1,1 GB". */
export function sizeLabel(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return ''
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let u = 0
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  const text = v < 10 ? v.toFixed(1).replace('.', ',').replace(',0', '') : String(Math.round(v))
  return `${text} ${units[u]}`
}

const two = (n) => String(n).padStart(2, '0')

/** "14:05" today, "ieri", "3 dic" this year, "3 dic 2025" before. In the computer's time zone. */
export function dateLabel(ms, now = Date.now()) {
  if (!ms) return ''
  const d = new Date(ms)
  const t = new Date(now)
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  if (same(d, t)) return `${two(d.getHours())}:${two(d.getMinutes())}`
  const y = new Date(now - 86_400_000)
  if (same(d, y)) return 'ieri'
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== t.getFullYear() ? ` ${d.getFullYear()}` : ''}`
}

/** "3 dic 2026, 14:05" for the sheet. */
export function fullDate(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`
}

const VERB = { opened: 'Aperto da te', modified: 'Modificato da te', created: 'Creato da te', uploaded: 'Caricato da te' }

/** A card's line, as Drive's Home: "Aperto da te · 11:22"; without an act of yours, the row's line. */
export function actLine(item, now = Date.now()) {
  if (item.act && VERB[item.act.verb]) return `${VERB[item.act.verb]} · ${dateLabel(item.act.at, now)}`
  return rowLine(item, now)
}

/** Where a suggested folder is: "in Condivisi con me", "in un Drive condiviso", "in Il mio Drive". */
export function placeLine(item) {
  if (item.drive) return 'in un Drive condiviso'
  if (item.mine === false && item.owner) return 'in Condivisi con me'
  return item.mine ? 'in Il mio Drive' : ''
}

/** The two ways to show a list; the grid first, as Drive. */
export const LAYOUTS = ['grid', 'list']
export const checkLayout = (v) => (LAYOUTS.includes(v) ? v : 'grid')

/** A row's second line: date, size, owner when it is not you. */
export function rowLine(item, now = Date.now()) {
  return [dateLabel(item.modified, now), item.folder ? '' : sizeLabel(item.size), item.owner ? item.owner : ''].filter(Boolean).join(' · ')
}

/** The kind of a row in words, for screen readers and the sheet. */
export const KIND_NAME = {
  folder: 'Cartella',
  drive: 'Drive condiviso',
  doc: 'Documento',
  sheet: 'Foglio',
  slides: 'Presentazione',
  form: 'Modulo',
  drawing: 'Disegno',
  pdf: 'PDF',
  image: 'Immagine',
  video: 'Video',
  audio: 'Audio',
  archive: 'Archivio',
  text: 'Testo',
  file: 'File'
}

/**
 * Where the panel is: a view, and the folders opened in it, outermost first
 * ({ view, path: [{ id, name, drive }] }). The open folder is the last of the path.
 */
export const home = (view = 'home') => ({ view, path: [] })

/** Into a folder (or a shared drive, or a shortcut's target) from the current place. */
export function enter(nav, item) {
  // A shortcut's own drive is not its target's: the worker finds the target's (`find`).
  if (item.target) return { view: nav.view, path: [...nav.path, { id: item.target, name: item.name, drive: null, find: true }] }
  return { view: nav.view, path: [...nav.path, { id: item.id, name: item.name, drive: item.drive ?? null }] }
}

/** Back to a crumb: -1 is the view itself. */
export const upTo = (nav, index) => ({ view: nav.view, path: nav.path.slice(0, index + 1) })

/** The open folder, else null (a view's own list). */
export const openFolder = (nav) => nav.path.at(-1) ?? null

/** A kept place, checked: anything wrong is the start. */
export function checkNav(kept) {
  const okView = (v) => VIEWS.some((x) => x.key === v) || v === 'search'
  if (!kept || !okView(kept.view) || !Array.isArray(kept.path)) return home()
  const path = kept.path
    .filter((c) => c && typeof c.id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(c.id) && typeof c.name === 'string')
    .slice(0, 30)
    .map((c) => ({ id: c.id, name: c.name.slice(0, 200), drive: typeof c.drive === 'string' ? c.drive : null, ...(c.find === true ? { find: true } : {}) }))
  return { view: kept.view, path }
}

/**
 * Where a drop goes: on a folder row, into it; else into the open folder; else (a list such as
 * Recenti or Condivisi) into Il mio Drive. { parent, name }.
 */
export function dropTarget(nav, row) {
  if (row && row.folder) return { parent: row.target ?? row.id, name: row.name }
  const f = openFolder(nav)
  if (f) return { parent: f.id, name: f.name }
  return { parent: 'root', name: 'Il mio Drive' }
}

/** Where "Nuova cartella" makes it: the open folder, or Il mio Drive (from Home and Il mio Drive). */
export function newFolderParent(nav) {
  const f = openFolder(nav)
  if (f) return { parent: f.id, name: f.name }
  return nav.view === 'mydrive' || nav.view === 'home' ? { parent: 'root', name: 'Il mio Drive' } : null
}

/** How much of a file is sent, in whole percent (an empty file is done). */
export const percent = (done, total) => (total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100)
