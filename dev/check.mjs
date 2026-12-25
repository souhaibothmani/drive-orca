// Drives the real panel (panel/app.js) against dev/mock.js in headless Chromium: screenshots of
// every screen plus the checks a unit test cannot see (drops, uploads, the kept place, links).
//
//   python3 -m http.server 8792 --bind 127.0.0.1 --directory .   (from the repo root)
//   CHROME=/path/to/chrome-headless-shell node dev/check.mjs out/   (PORT=… for another port)
// Needs playwright-core next to it (npm i --no-save playwright-core); not a repo dependency.
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const url = `http://127.0.0.1:${process.env.PORT || 8792}/dev/harness.html`
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2 })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const fail = (m) => {
  console.log('FAIL', m)
  process.exitCode = 1
}
const ok = (cond, m) => (cond ? console.log('ok  ', m) : fail(m))
const snap = async (name) => {
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${out}/${name}.png` })
}
const calls = (name) => page.evaluate((n) => window.__calls.filter((c) => c.name === n).map((c) => c.input), name)
const toastText = async () => (await page.locator('.toast').last().textContent().catch(() => '')) || ''

// ---------- set-up ----------
await page.goto(url + '#setup')
await page.evaluate(() => sessionStorage.clear())
await page.goto(url + '#setup')
await page.waitForSelector('#client-id')
await page.click('button:has-text("Copia il prompt")')
await page.waitForFunction(() => !!window.__copied)
ok(/Google Drive API/.test(await page.evaluate(() => window.__copied)), 'Copia il prompt copies the prompt for Claude in Chrome')
await page.click('button:has-text("Apri la console")')
ok((await page.evaluate(() => window.__opened)).some((u) => u.startsWith('https://console.cloud.google.com/')), 'Apri la console opens Google Cloud')
await page.evaluate(() => (window.__copied = null))
await page.fill('#client-id', 'nope')
await page.fill('#client-secret', 'x')
await page.click('button:has-text("Salva")')
await page.waitForSelector('.error')
ok(/googleusercontent/.test(await page.textContent('.error')), 'a wrong client id is refused in words')
await page.fill('#client-id', '123-abc.apps.googleusercontent.com')
await page.fill('#client-secret', 'GOCSPX-x')
await page.click('button:has-text("Salva")')
await page.waitForSelector('button:has-text("Aggiungi account Google")')
await snap('01-setup')
await page.click('button:has-text("Aggiungi account Google")')
await page.waitForSelector('#redirect')
ok((await page.evaluate(() => window.__opened)).some((u) => u.startsWith('https://accounts.google.com/')), 'the sign-in page opens in the browser')
await page.fill('#redirect', 'http://127.0.0.1:1/?state=s&code=c')
await page.click('button:has-text("Collega")')
await page.waitForSelector('.card')
ok(true, 'a pasted address signs in and opens Home')

// ---------- Home, in the grid ----------
await page.goto(url)
await page.evaluate(() => sessionStorage.clear())
await page.goto(url)
await page.waitForSelector('.card')
ok((await page.locator('.tab.on').textContent()) === 'Home', 'Home first')
ok((await page.locator('.seg-b.on').getAttribute('aria-label')) === 'Griglia', 'the grid is the first view')
await page.waitForSelector('.tile')
ok((await page.locator('.sec-h').allTextContents()).join('|') === 'Cartelle suggerite|File suggeriti', 'Home: suggested folders, then suggested files')
ok((await page.locator('.tile').count()) === 4, 'four suggested folders')
ok(/in Condivisi con me/.test(await page.textContent('.tile >> nth=1')), 'a folder shared with you says so')
ok(/in un Drive condiviso/.test(await page.textContent('.tile >> nth=3')), 'a folder of a shared drive says so')
ok(/^(Aperto|Modificato|Creato|Caricato) da te · /.test(await page.textContent('.card .card-f small')), 'a card says what you last did, and when')
await page.waitForSelector('.card .pic img')
ok((await calls('file.thumb')).every((c) => c.small === true), 'cards ask for small previews')
await page.waitForFunction(() => document.querySelectorAll('.card .pic img').length >= 3)
ok(await page.locator('.card').evaluateAll((cs) => cs.every((c) => !c.querySelector('img') || /Contratto|Logo|Presentazione|Fattura/.test(c.textContent))), 'previews only on cards that have one')
ok(new Set((await calls('file.thumb')).map((c) => c.id)).size === (await calls('file.thumb')).length, 'each preview asked once')
await snap('02-home')
await page.click('.sec-h:has-text("Cartelle suggerite")')
ok((await page.locator('.tile').count()) === 0, 'a section closes with its title')
await page.click('.sec-h:has-text("Cartelle suggerite")')
await page.waitForSelector('.tile')
// A drop on a folder tile goes into that folder.
await page.evaluate(() => {
  const dt = new DataTransfer()
  dt.items.add(new File(['abc'], 'tile.txt', { type: 'text/plain' }))
  const el = document.querySelector('.tile[data-id="f1"]')
  el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
  document.querySelector('.tile[data-id="f1"]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
})
await page.waitForSelector('.tray .up.done')
ok((await calls('upload.start')).at(-1).parent === 'f1', 'a drop on a folder tile goes into it')
await page.click('.tray button:has-text("Chiudi")')
await page.click('.tile >> text=Clienti')
await page.waitForSelector('.crumbs .crumb')
ok((await page.textContent('.crumbs')).startsWith('Home'), 'a suggested folder opens under Home')
await page.waitForSelector('.sec-h.plain')
ok((await page.locator('.sec-h.plain').allTextContents()).join('|') === 'Cartelle|File', 'a folder in the grid: folders, then files')
await page.click('.crumbs .crumb')
await page.waitForSelector('.tile')

// ---------- the list ----------
await page.click('.seg-b[aria-label="Elenco"]')
await page.click('.tab:has-text("Il mio Drive")')
await page.waitForSelector('.row')
ok((await page.locator('.tab.on').textContent()) === 'Il mio Drive', 'Il mio Drive')
ok((await page.locator('.row').count()) === 10, 'ten rows on the first page')
await page.click('button:has-text("Carica altri")')
await page.waitForFunction(() => document.querySelectorAll('.row').length === 11)
ok(true, '"Carica altri" adds the next page')
await snap('02-list')
await page.click('.row.folder >> text=Fatture 2026')
await page.waitForSelector('.crumbs .crumb')
ok((await page.textContent('.crumbs')).includes('Fatture 2026'), 'into a folder: its name in the path')
ok((await calls('files.list')).at(-1).folder === 'f2', 'files.list asks for that folder')
await page.click('.crumbs .crumb')
await page.waitForFunction(() => !document.querySelector('.crumbs .crumb'))
ok(true, 'the path goes back')

// ---------- the sheet ----------
await page.click('.row >> text=Contratto firmato.pdf')
await page.waitForSelector('.sheet .preview img')
ok(true, 'a file opens its sheet with the preview')
await snap('03-sheet')
await page.click('.sheet button:has-text("Copia link")')
await page.waitForFunction(() => !!window.__copied)
ok(/drive\.google\.com/.test(await page.evaluate(() => window.__copied)), 'Copia link copies the Drive link')
await page.click('.sheet button:has-text("Scarica")')
await page.waitForFunction(() => /Salvato in Download/.test(document.body.innerText))
ok(true, 'Scarica says where the file went')
await page.click('.sheet button:has-text("Copia file")')
await page.waitForFunction(() => /Copiato negli appunti/.test(document.body.innerText))
ok(true, 'Copia file says it is on the clipboard')
await page.click('.sheet button:has-text("Apri in Drive")')
ok((await page.evaluate(() => window.__opened)).some((u) => u.includes('drive.google.com/file/d/')), 'Apri in Drive opens the browser')
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('.sheet'))
ok(true, 'Esc closes the sheet')
await page.click('.row >> text=Budget 2027')
await page.waitForSelector('.sheet button:has-text("Scarica (XLSX)")')
ok(true, 'a Google sheet downloads as Excel')
await page.click('#back')

// ---------- new folder ----------
await page.click('button:has-text("Nuova cartella")')
await page.waitForSelector('#folder-name')
ok(await page.evaluate(() => document.activeElement?.id === 'folder-name'), 'the name field takes the keyboard')
await page.fill('#folder-name', 'Preventivi')
await page.click('button:has-text("Crea")')
await page.waitForSelector('.row >> text=Preventivi')
ok((await calls('folder.create')).at(-1).parent === 'root', 'the folder is made in Il mio Drive')

// ---------- uploads ----------
await page.setInputFiles('.toolbar input[type=file]', [{ name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('ciao') }])
await page.waitForSelector('.tray .up.done')
ok((await calls('upload.start')).at(-1).parent === 'root', 'Carica uploads to the folder on screen')
ok(await page.locator('.row >> text=nota.txt').count() === 1, 'the uploaded file shows in the list')
// A bigger file goes in pieces, in order.
await page.setInputFiles('.toolbar input[type=file]', [{ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(120 * 1024, 1) }])
await page.waitForFunction(() => document.querySelectorAll('.tray .up.done').length === 2)
const lastId = (await calls('upload.part')).at(-1).uploadId
const parts = (await calls('upload.part')).filter((p) => p.uploadId === lastId)
ok(parts.map((p) => p.index).join() === '0,1,2', 'a 120 KB file goes in three pieces, in order')
// An error from Drive shows on its line.
await page.setInputFiles('.toolbar input[type=file]', [{ name: 'errore.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('x') }])
await page.waitForSelector('.tray .up.error')
ok(/500/.test(await page.textContent('.tray .up.error')), 'a failed upload says why')
await snap('04-uploads')
await page.click('.tray button:has-text("Chiudi")')
ok((await page.locator('.tray').count()) === 0, 'Chiudi clears the finished uploads')

// A drop on a folder row goes into that folder; a drop elsewhere into the folder on screen.
const drop = async (selector, name) =>
  page.evaluate(
    ({ selector, name }) => {
      const dt = new DataTransfer()
      dt.items.add(new File(['abc'], name, { type: 'text/plain' }))
      document.querySelector(selector).dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
      // The first dragover draws the overlay (a new screen): the drop lands on what is there now.
      document.querySelector(selector).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    },
    { selector, name }
  )
await page.evaluate(() => {
  const dt = new DataTransfer()
  dt.items.add(new File(['a'], 'x.txt'))
  document.querySelector('#list').dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
})
await page.waitForSelector('.drop')
ok(/Rilascia per caricare/.test(await page.textContent('.drop')), 'dragging files shows where they go')
await snap('05-drag')
await drop('.row.folder[data-id="f1"]', 'brief.txt')
await page.waitForSelector('.tray .up.done')
ok((await calls('upload.start')).at(-1).parent === 'f1' && (await calls('upload.start')).at(-1).name === 'brief.txt', 'a drop on the Clienti row goes into Clienti')
ok((await page.locator('.drop').count()) === 0, 'the drop overlay goes after the drop')
await drop('#list', 'altro.txt')
await page.waitForFunction(() => document.querySelectorAll('.tray .up.done').length === 2)
ok((await calls('upload.start')).at(-1).parent === 'root', 'a drop on the list goes into the folder on screen')
await page.click('.tray button:has-text("Chiudi")')

// ---------- tabs, search, accounts ----------
await page.click('.tab:has-text("Condivisi")')
await page.waitForSelector('.row >> text=Listino partner.xlsx')
ok(/Sam Lee/.test(await page.textContent('.row')), 'Condivisi shows who owns the file')
await page.click('.tab:has-text("Drive condivisi")')
await page.waitForSelector('.row >> text=Team Vendite')
await page.click('.row >> text=Team Vendite')
await page.waitForSelector('.row >> text=Script call')
ok((await calls('files.list')).at(-1).drive === 'd1', 'inside a shared drive the drive is asked for')
await page.fill('#search', 'fattura')
await page.waitForFunction(() => document.querySelectorAll('.row').length === 2 && document.querySelector('.crumbs').textContent.includes('Ricerca'))
ok((await calls('files.list')).at(-1).query === 'fattura', 'search asks once after the typing')
ok((await calls('files.list')).filter((c) => c.view === 'search').length === 1, 'one search, not one per letter')
ok(await page.evaluate(() => document.activeElement?.id === 'search'), 'the search box keeps the keyboard')
await snap('06-search')
await page.keyboard.press('Escape')
await page.waitForFunction(() => document.querySelector('.tab.on')?.textContent === 'Home')
ok(true, 'Esc in the search goes back to Home')
await page.selectOption('.acct-pick', 'google:studio@example.org')
await page.waitForTimeout(200)
ok((await calls('files.list')).at(-1).accountId === 'google:studio@example.org', 'the account switch reads the other account')

// ---------- kept across a reload ----------
await page.click('.row.folder >> text=Clienti')
await page.waitForSelector('.crumbs .crumb')
await page.evaluate(async () => (await import('./keep.js')).flushKeptNow())
await page.waitForTimeout(100)
await page.reload()
await page.waitForSelector('.crumbs .crumb')
ok((await page.textContent('.crumbs')).includes('Clienti'), 'the folder is kept across a panel switch')
ok((await page.inputValue('.acct-pick')) === 'google:studio@example.org', 'and the account')

// ---------- settings ----------
await page.click('[aria-label="Impostazioni e account"]')
await page.waitForSelector('.acct')
ok((await page.locator('.acct').count()) === 2, 'settings list the accounts')
await snap('07-settings')
const startsBefore = (await calls('upload.start')).length
await drop('.setup', 'nota.txt')
await page.waitForTimeout(300)
ok((await calls('upload.start')).length === startsBefore && (await page.locator('.drop').count()) === 0, 'files dropped on the settings are not uploaded')
await page.click('[aria-label="Indietro"]')
await page.waitForSelector('.row')

const text = await page.evaluate(() => document.body.innerText)
ok(!/\p{Extended_Pictographic}/u.test(text), 'no emoji in the UI')
ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors))
await browser.close()
