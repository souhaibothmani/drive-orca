// src/drive.ts: Drive API answers -> rows, and the query of each list. Invented data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actOf, cleanName, exportFor, freeName, kindOf, listQuery, quoted, suggestedFolders, toDetails, toDriveRow, toItem } from '../src/drive.ts'

test('rows: kind, size, owner only when not me, shortcuts open their target', () => {
  const doc = toItem({ id: 'a1', name: 'Piano', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-12-20T10:00:00Z', owners: [{ displayName: 'Robin Vale', me: true }], webViewLink: 'https://docs.google.com/d/a1' })
  assert.equal(doc.kind, 'doc')
  assert.equal(doc.size, null)
  assert.equal(doc.owner, null)
  assert.equal(doc.modified, Date.UTC(2026, 11, 20, 10))
  const pdf = toItem({ id: 'a2', name: 'x.pdf', mimeType: 'application/pdf', size: '2048', owners: [{ displayName: 'Sam Lee', me: false }], shared: true, hasThumbnail: true })
  assert.deepEqual([pdf.kind, pdf.size, pdf.owner, pdf.shared, pdf.thumb], ['pdf', 2048, 'Sam Lee', true, true])
  const sc = toItem({ id: 's1', name: 'Clienti', mimeType: 'application/vnd.google-apps.shortcut', shortcutDetails: { targetId: 'f9', targetMimeType: 'application/vnd.google-apps.folder' } })
  assert.deepEqual([sc.folder, sc.target, sc.kind], [true, 'f9', 'folder'])
  assert.equal(toItem({}).name, 'Senza nome')
  assert.deepEqual([kindOf('application/octet-stream', 'conti.xlsx'), kindOf('application/zip'), kindOf('video/mp4'), kindOf('text/csv')], ['sheet', 'archive', 'video', 'sheet'])
})

test('a shared drive opens like a folder, inside itself', () => {
  const d = toDriveRow({ id: 'd1', name: 'Team Vendite', createdTime: '2026-01-01T00:00:00Z' })
  assert.deepEqual([d.folder, d.kind, d.drive, d.id], [true, 'drive', 'd1', 'd1'])
})

test('details: Google files export as PDF (a sheet as Excel); canAdd only on folders', () => {
  assert.equal(exportFor('application/vnd.google-apps.spreadsheet').ext, 'xlsx')
  assert.equal(exportFor('application/vnd.google-apps.presentation').ext, 'pdf')
  assert.equal(exportFor('application/vnd.google-apps.form'), null)
  assert.equal(exportFor('application/pdf'), null)
  const d = toDetails({ id: 'f1', name: 'Clienti', mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true }, lastModifyingUser: { me: true } })
  assert.equal(d.canAdd, true)
  assert.equal(d.modifiedBy, 'tu')
  assert.equal(toDetails({ id: 'f2', name: 'a.pdf', mimeType: 'application/pdf', capabilities: { canAddChildren: true } }).canAdd, false)
})

test('queries: folders first by name, never the bin; search by name and content in every drive', () => {
  const f = listQuery({ view: 'mydrive', folder: 'f1' })
  assert.equal(f.q, "'f1' in parents and trashed = false")
  assert.equal(f.orderBy, 'folder,name_natural')
  assert.equal(f.supportsAllDrives, 'true')
  const inDrive = listQuery({ view: 'drives', folder: 'x9', drive: 'd1' })
  assert.deepEqual([inDrive.corpora, inDrive.driveId], ['drive', 'd1'])
  assert.equal(listQuery({ view: 'mydrive' }).q, "'root' in parents and trashed = false")
  assert.match(listQuery({ view: 'recent' }).q, /mimeType != 'application\/vnd\.google-apps\.folder'/)
  assert.equal(listQuery({ view: 'shared' }).orderBy, 'sharedWithMeTime desc')
  const s = listQuery({ view: 'search', query: "l'offerta \\ 2026" })
  assert.equal(s.q, "(name contains 'l\\'offerta \\\\ 2026' or fullText contains 'l\\'offerta \\\\ 2026') and trashed = false")
  assert.equal(s.orderBy, undefined)
  assert.equal(s.corpora, 'allDrives')
  assert.equal(listQuery({ view: 'recent', pageToken: 'tok' }).pageToken, 'tok')
  assert.equal(quoted("a'b"), "'a\\'b'")
})

test('Home: files and folders you opened last, in every drive; what you last did with each', () => {
  const home = listQuery({ view: 'home' })
  assert.equal(home.q, "mimeType != 'application/vnd.google-apps.folder' and trashed = false and viewedByMeTime > '1970-01-01T00:00:00'")
  assert.deepEqual([home.orderBy, home.corpora, home.pageSize], ['viewedByMeTime desc', 'allDrives', '30'])
  assert.match(home.fields, /viewedByMeTime/)
  const f = suggestedFolders()
  assert.equal(f.q, "mimeType = 'application/vnd.google-apps.folder' and trashed = false and viewedByMeTime > '1970-01-01T00:00:00'")
  assert.deepEqual([f.orderBy, f.corpora, f.pageSize, f.supportsAllDrives, f.includeItemsFromAllDrives], ['viewedByMeTime desc', 'allDrives', '8', 'true', 'true'])
  // Inside a folder Home lists the folder, as the other views.
  assert.equal(listQuery({ view: 'home', folder: 'f1' }).q, "'f1' in parents and trashed = false")
  const t = (h, m = 0) => new Date(Date.UTC(2026, 11, 24, h, m)).toISOString()
  const ms = (h, m = 0) => Date.UTC(2026, 11, 24, h, m)
  assert.deepEqual(actOf({ viewedByMeTime: t(11), modifiedByMeTime: t(9), createdTime: t(8) }, true, false), { verb: 'opened', at: ms(11) })
  assert.deepEqual(actOf({ viewedByMeTime: t(11), modifiedByMeTime: t(11, 1), createdTime: t(8) }, true, false), { verb: 'modified', at: ms(11, 1) })
  // Saved at once after made: made (a Google file) or uploaded (any other).
  assert.deepEqual(actOf({ viewedByMeTime: t(10), modifiedByMeTime: t(10), createdTime: t(10) }, true, true), { verb: 'created', at: ms(10) })
  assert.deepEqual(actOf({ modifiedByMeTime: t(10), createdTime: t(10) }, true, false), { verb: 'uploaded', at: ms(10) })
  // Not yours: changed by you is "modified", never "uploaded".
  assert.deepEqual(actOf({ modifiedByMeTime: t(10), createdTime: t(10) }, false, false), { verb: 'modified', at: ms(10) })
  assert.equal(actOf({ createdTime: t(10) }, true, false), null)
  const it = toItem({ id: 'a1', name: 'Piano', mimeType: 'application/vnd.google-apps.document', owners: [{ me: true }], viewedByMeTime: t(12), modifiedByMeTime: t(9), createdTime: t(9) })
  assert.deepEqual([it.mine, it.act], [true, { verb: 'opened', at: ms(12) }])
  assert.deepEqual([toDriveRow({ id: 'd1' }).mine, toDriveRow({ id: 'd1' }).act], [false, null])
})

test('download names: no path, never over a file there', async () => {
  assert.equal(cleanName('../a/b:c.pdf'), '.._a_b_c.pdf'.replace(/^\.+/, ''))
  assert.equal(cleanName(''), 'file')
  const taken = new Set(['report.pdf', 'report (2).pdf'])
  assert.equal(await freeName('report.pdf', async (n) => taken.has(n)), 'report (3).pdf')
  assert.equal(await freeName('nuovo.txt', async (n) => taken.has(n)), 'nuovo.txt')
})
