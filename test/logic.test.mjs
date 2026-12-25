// panel/logic.js: sizes, dates, the folder path and where a drop goes. Invented data only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { VIEWS, actLine, checkLayout, checkNav, dateLabel, dropTarget, enter, home, newFolderParent, openFolder, percent, placeLine, rowLine, sizeLabel, upTo } from '../panel/logic.js'

test('sizes in Italian', () => {
  assert.deepEqual([0, 820, 14 * 1024, 3.2 * 1048576, 1.1 * 1073741824, null].map(sizeLabel), ['0 B', '820 B', '14 KB', '3,2 MB', '1,1 GB', ''])
  assert.equal(sizeLabel(1024), '1 KB')
})

test('dates: the time today, ieri, then the day', () => {
  const now = new Date(2026, 11, 22, 15, 0).getTime()
  assert.equal(dateLabel(new Date(2026, 11, 22, 9, 5).getTime(), now), '09:05')
  assert.equal(dateLabel(new Date(2026, 11, 21, 23, 0).getTime(), now), 'ieri')
  assert.equal(dateLabel(new Date(2026, 11, 3).getTime(), now), '3 dic')
  assert.equal(dateLabel(new Date(2025, 2, 3).getTime(), now), '3 mar 2025')
  assert.equal(rowLine({ modified: new Date(2026, 11, 3).getTime(), size: 2048, folder: false, owner: 'Sam Lee' }, now), '3 dic · 2 KB · Sam Lee')
  assert.equal(rowLine({ modified: null, size: null, folder: true, owner: null }, now), '')
})

test('Home first; the grid first; card lines say what you did, folder lines where they are', () => {
  assert.equal(VIEWS[0].key, 'home')
  assert.deepEqual(home(), { view: 'home', path: [] })
  assert.deepEqual([checkLayout(undefined), checkLayout('list'), checkLayout('tiles')], ['grid', 'list', 'grid'])
  const now = new Date(2026, 11, 24, 15, 0).getTime()
  assert.equal(actLine({ act: { verb: 'opened', at: new Date(2026, 11, 24, 11, 22).getTime() } }, now), 'Aperto da te · 11:22')
  assert.equal(actLine({ act: { verb: 'uploaded', at: new Date(2026, 11, 4).getTime() } }, now), 'Caricato da te · 4 dic')
  assert.equal(actLine({ act: null, modified: new Date(2026, 11, 3).getTime(), size: 2048, folder: false, owner: null }, now), '3 dic · 2 KB')
  assert.equal(placeLine({ mine: false, owner: 'Sam Lee', drive: null }), 'in Condivisi con me')
  assert.equal(placeLine({ mine: false, owner: null, drive: 'd1' }), 'in un Drive condiviso')
  assert.equal(placeLine({ mine: true, owner: null, drive: null }), 'in Il mio Drive')
  // From Home a new folder goes in Il mio Drive.
  assert.deepEqual(newFolderParent(home()), { parent: 'root', name: 'Il mio Drive' })
})

test('the folder path: in, up, the open folder; a kept path is checked', () => {
  let n = home()
  n = enter(n, { id: 'f1', name: 'Clienti', drive: null })
  n = enter(n, { id: 's1', target: 'f9', name: 'Acme', drive: 'd1' })
  // Through a shortcut: the target, and its drive found by the worker (not the shortcut's).
  assert.deepEqual(openFolder(n), { id: 'f9', name: 'Acme', drive: null, find: true })
  assert.deepEqual(upTo(n, 0).path.map((c) => c.id), ['f1'])
  assert.deepEqual(upTo(n, -1).path, [])
  assert.deepEqual(checkNav({ view: 'nope', path: [] }), home())
  assert.deepEqual(checkNav({ view: 'shared', path: [{ id: 'bad id!', name: 'x' }, { id: 'ok1', name: 'Ok' }] }).path, [{ id: 'ok1', name: 'Ok', drive: null }])
  assert.deepEqual(checkNav(null), home())
})

test('a drop: into a folder row, else the open folder, else Il mio Drive', () => {
  const n = enter(home('shared'), { id: 'f1', name: 'Clienti' })
  assert.deepEqual(dropTarget(n, { id: 'f2', name: 'Acme', folder: true }), { parent: 'f2', name: 'Acme' })
  assert.deepEqual(dropTarget(n, { id: 'x', name: 'a.pdf', folder: false }), { parent: 'f1', name: 'Clienti' })
  assert.deepEqual(dropTarget(home('recent'), null), { parent: 'root', name: 'Il mio Drive' })
  assert.deepEqual(newFolderParent(home('recent')), null)
  assert.deepEqual(newFolderParent(home('mydrive')), { parent: 'root', name: 'Il mio Drive' })
  assert.equal(percent(5, 10), 50)
  assert.equal(percent(0, 0), 100)
})

test('the prompt for Claude in Chrome: the Drive API, the scope the worker asks for, a Desktop client, no secret sent anywhere', async () => {
  const { claudePrompt, DRIVE_SCOPE, STEPS } = await import('../panel/setup.js')
  const { SCOPES } = await import('../src/oauth.ts')
  const p = claudePrompt()
  assert.ok(SCOPES.includes(DRIVE_SCOPE))
  assert.match(p, /"Google Drive API" and enable it/)
  assert.ok(p.includes(DRIVE_SCOPE))
  assert.match(p, /"Desktop app"/)
  assert.match(p, /Do not send the ID or the secret anywhere/)
  assert.match(p, /from scratch/)
  assert.match(p, /Create a project named "Orca Drive"/)
  assert.match(p, /Publish app/)
  assert.match(p, /Do not change or delete any other project/)
  assert.ok(!/Orca Mail/.test(p), 'no project of another plugin is assumed')
  // The worker copies at most 4000 characters.
  assert.ok(p.length < 4000)
  assert.ok(STEPS.some((s) => s.includes(DRIVE_SCOPE)))
})
