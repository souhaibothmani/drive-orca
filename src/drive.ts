// From what the Drive API (v3) answers to what the panel shows, and the queries for each list.
// Pure functions: the worker does the calls, the tests run these on invented data.
import { safeName } from './clip.ts'
import type { Details, Item, Kind, View } from './protocol'

export const API = 'https://www.googleapis.com/drive/v3'
export const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'
export const FOLDER = 'application/vnd.google-apps.folder'
const SHORTCUT = 'application/vnd.google-apps.shortcut'

/** Rows per page. */
export const PAGE_SIZE = 100
/** Only what you opened once: Home never fills up with files you never saw. */
const OPENED = "viewedByMeTime > '1970-01-01T00:00:00'"
/** Home: the suggested files of a page, and the suggested folders. */
export const HOME_FILES = 30
export const HOME_FOLDERS = 8

const FILE_FIELDS = 'id,name,mimeType,size,modifiedTime,createdTime,viewedByMeTime,modifiedByMeTime,owners(displayName,me),shared,starred,webViewLink,hasThumbnail,driveId,shortcutDetails(targetId,targetMimeType)'
export const LIST_FIELDS = `nextPageToken,files(${FILE_FIELDS})`
export const DETAIL_FIELDS = `${FILE_FIELDS},lastModifyingUser(displayName,me),description,capabilities(canAddChildren)`

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const time = (v: unknown): number | null => {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(ms) ? ms : null
}

/** A text for a Drive query between single quotes: backslash and quote escaped. */
export const quoted = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

const GOOGLE_KINDS: Record<string, Kind> = {
  [FOLDER]: 'folder',
  'application/vnd.google-apps.document': 'doc',
  'application/vnd.google-apps.spreadsheet': 'sheet',
  'application/vnd.google-apps.presentation': 'slides',
  'application/vnd.google-apps.form': 'form',
  'application/vnd.google-apps.drawing': 'drawing'
}

/** The icon of a file: by its type, then by its extension. */
export function kindOf(mime: string, name = ''): Kind {
  if (GOOGLE_KINDS[mime]) return GOOGLE_KINDS[mime]
  if (mime === 'application/pdf') return 'pdf'
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (/zip|compressed|x-tar|x-7z|x-rar|gzip/.test(mime)) return 'archive'
  if (/spreadsheet|excel|csv/.test(mime) || /\.(xlsx?|csv|numbers)$/i.test(name)) return 'sheet'
  if (/wordprocessing|msword|rtf/.test(mime) || /\.(docx?|pages|rtf)$/i.test(name)) return 'doc'
  if (/presentation|powerpoint/.test(mime) || /\.(pptx?|key)$/i.test(name)) return 'slides'
  if (mime.startsWith('text/') || /json|xml|javascript/.test(mime)) return 'text'
  return 'file'
}

/** Google files have no bytes of their own: they download as PDF (a sheet as Excel). */
export function exportFor(mime: string): { mime: string; ext: string } | null {
  if (mime === 'application/vnd.google-apps.spreadsheet') return { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' }
  if (mime === 'application/vnd.google-apps.document' || mime === 'application/vnd.google-apps.presentation' || mime === 'application/vnd.google-apps.drawing') return { mime: 'application/pdf', ext: 'pdf' }
  return null
}

/** A Google file other than these (a form, a site, a map) has nothing to download. */
export const isGoogleType = (mime: string) => mime.startsWith('application/vnd.google-apps.')

/** Within this of each other, two times are the same moment (a file made and saved at once). */
const SAME_MS = 2 * 60_000

/**
 * What you last did with a file, as Drive's Home says it: opened, modified, made (a Google file)
 * or uploaded (any other), and when. Null when Drive knows of nothing you did.
 */
export function actOf(raw: unknown, mine: boolean, google: boolean): Item['act'] {
  const f = obj(raw)
  const viewed = time(f.viewedByMeTime)
  const changed = time(f.modifiedByMeTime)
  const created = time(f.createdTime)
  if (viewed !== null && (changed === null || viewed > changed + SAME_MS)) return { verb: 'opened', at: viewed }
  if (changed === null) return null
  if (mine && created !== null && Math.abs(changed - created) < SAME_MS) return { verb: google ? 'created' : 'uploaded', at: changed }
  return { verb: 'modified', at: changed }
}

export function toItem(raw: unknown): Item {
  const f = obj(raw)
  let mime = str(f.mimeType) ?? 'application/octet-stream'
  const name = str(f.name) ?? 'Senza nome'
  const short = obj(f.shortcutDetails)
  let target: string | null = null
  if (mime === SHORTCUT && str(short.targetId)) {
    // A shortcut opens what it points to, and looks like it.
    target = str(short.targetId)
    mime = str(short.targetMimeType) ?? mime
  }
  const owner = arr(f.owners).map(obj).find((o) => o.me !== true)
  const mine = arr(f.owners).map(obj).some((o) => o.me === true)
  const size = Number(f.size)
  return {
    id: str(f.id) ?? '',
    name,
    mime,
    kind: kindOf(mime, name),
    folder: mime === FOLDER,
    target,
    size: Number.isFinite(size) && str(f.size) ? size : null,
    modified: time(f.modifiedTime),
    owner: !mine && owner ? str(owner.displayName) : null,
    shared: f.shared === true,
    starred: f.starred === true,
    webUrl: str(f.webViewLink),
    thumb: f.hasThumbnail === true,
    drive: str(f.driveId),
    mine,
    act: actOf(f, mine, isGoogleType(mime))
  }
}

/** A shared drive (GET /drives) as a row: it opens like a folder. */
export function toDriveRow(raw: unknown): Item {
  const d = obj(raw)
  const id = str(d.id) ?? ''
  return {
    id,
    name: str(d.name) ?? 'Drive condiviso',
    mime: FOLDER,
    kind: 'drive',
    folder: true,
    target: null,
    size: null,
    modified: time(d.createdTime),
    owner: null,
    shared: true,
    starred: false,
    webUrl: id ? `https://drive.google.com/drive/folders/${encodeURIComponent(id)}` : null,
    thumb: false,
    drive: id || null,
    mine: false,
    act: null
  }
}

export function toDetails(raw: unknown): Details {
  const f = obj(raw)
  const item = toItem(raw)
  const by = obj(f.lastModifyingUser)
  return {
    ...item,
    created: time(f.createdTime),
    modifiedBy: by.me === true ? 'tu' : str(by.displayName),
    description: str(f.description),
    exportAs: exportFor(item.mime),
    canAdd: item.folder && obj(f.capabilities).canAddChildren === true
  }
}

export type ListAsk = { view: View; folder?: string | null; drive?: string | null; query?: string | null; pageToken?: string | null }

/**
 * The files.list query of a list. A folder: its children, folders first, by name. Recenti: files
 * by recency. Condivisi: shared with me, newest first. Speciali: starred. Cerca: name and content
 * (Drive does not sort a full-text search). Never the bin.
 */
export function listQuery(ask: ListAsk): Record<string, string> {
  const q: Record<string, string> = {
    pageSize: String(PAGE_SIZE),
    fields: LIST_FIELDS,
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true'
  }
  if (ask.pageToken) q.pageToken = ask.pageToken
  if (ask.folder) {
    q.q = `${quoted(ask.folder)} in parents and trashed = false`
    q.orderBy = 'folder,name_natural'
    if (ask.drive) {
      q.corpora = 'drive'
      q.driveId = ask.drive
    }
    return q
  }
  switch (ask.view) {
    case 'home':
      // Drive's Home: the files you opened last, in every drive. Its folders: suggestedFolders.
      q.q = `mimeType != ${quoted(FOLDER)} and trashed = false and ${OPENED}`
      q.orderBy = 'viewedByMeTime desc'
      q.pageSize = String(HOME_FILES)
      q.corpora = 'allDrives'
      break
    case 'mydrive':
      q.q = "'root' in parents and trashed = false"
      q.orderBy = 'folder,name_natural'
      break
    case 'recent':
      q.q = `mimeType != ${quoted(FOLDER)} and trashed = false`
      q.orderBy = 'recency desc'
      break
    case 'shared':
      q.q = 'sharedWithMe and trashed = false'
      q.orderBy = 'sharedWithMeTime desc'
      break
    case 'starred':
      q.q = 'starred and trashed = false'
      q.orderBy = 'folder,name_natural'
      break
    case 'search': {
      const term = (ask.query ?? '').trim()
      q.q = `(name contains ${quoted(term)} or fullText contains ${quoted(term)}) and trashed = false`
      q.corpora = 'allDrives'
      break
    }
    default:
      throw new Error(`no files.list for ${ask.view}`)
  }
  return q
}

/** Home's folders: the ones you opened last, in every drive. */
export function suggestedFolders(): Record<string, string> {
  return {
    q: `mimeType = ${quoted(FOLDER)} and trashed = false and ${OPENED}`,
    orderBy: 'viewedByMeTime desc',
    pageSize: String(HOME_FOLDERS),
    fields: LIST_FIELDS,
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    corpora: 'allDrives'
  }
}

/**
 * A name for a download that is not taken: "report.pdf", then "report (2).pdf". `taken` says
 * whether a name is already in the folder.
 */
export async function freeName(name: string, taken: (n: string) => Promise<boolean>): Promise<string> {
  const ext = /\.[^.\s]{1,10}$/.exec(name)?.[0] ?? ''
  const stem = name.slice(0, name.length - ext.length)
  let candidate = name
  for (let i = 2; await taken(candidate); i++) candidate = `${stem} (${i})${ext}`
  return candidate
}

/** A file name with no path in it, no character Finder refuses, at most 200 bytes, extension kept (clip.ts). */
export const cleanName = (name: string, fallback = 'file') => safeName(name, fallback)
