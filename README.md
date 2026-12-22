# Drive for Orca

Google Drive in Orca's right sidebar: browse, search and preview your files and shared drives,
drop files in to upload them, copy a file or its link. Several Google accounts, one at a time.

The plugin never deletes, moves or renames a file: it has no code for it (a test checks).

## What it shows

- **Tabs**: **Il mio Drive**, **Recenti**, **Condivisi** (shared with you, newest first),
  **Speciali** (starred), **Drive condivisi** (shared drives; a click opens one like a folder).
- **Cerca in Drive**: names and content, in every drive. One search after you stop typing; Esc
  goes back.
- **Folders**: a click goes in; the path above goes back to any level. Folders first, by name.
  Shortcuts open what they point to. 100 rows a page, **Carica altri** for the next.
- **A file** opens its sheet: Drive's preview, **Apri in Drive**, **Copia link**, **Scarica** (to
  the Download folder, never over a file already there; Google Docs, Slides and Drawings as PDF,
  Sheets as Excel), **Copia file** (the file itself on the clipboard, macOS: paste it in Orca, the
  Finder, Mail or a chat), type, size, dates, owner, description.
- **Upload**: drag files from the Finder anywhere on the panel. On a folder row they go into that
  folder; elsewhere into the folder on screen; in Recenti, Condivisi, Speciali or a search into
  Il mio Drive. The bar at the bottom says where. Or **Carica** to pick files. Up to 200 MB a file;
  folders cannot be dropped (drop the files inside). The tray at the bottom shows each file:
  in coda, the percent sent, then "a Drive" (big files in 8 MB pieces), fatto, or the error.
- **Nuova cartella**: in the folder on screen, or in Il mio Drive.
- The account, the tab and the folder are kept when you switch panels.

## Set up (once)

The plugin signs in with your own Google OAuth app, as the Mail plugin does. You can use the same
app as Mail.

1. Open [Google Cloud Console](https://console.cloud.google.com/) on the project of your OAuth app.
2. **API e servizi**, **Libreria**: turn on the **Google Drive API**.
3. **Credenziali**: copy the **ID client** and the **client secret** of the OAuth client of type
   "App desktop". No new client or redirect is needed: it signs in on 127.0.0.1, as Mail.
4. In Orca, open **Drive** in the right sidebar, paste the two, **Salva**.
5. **Aggiungi account Google**: the browser opens; pick the account and allow. Google may say the
   app is not verified (it is yours): **Avanzate**, then **Vai a …**. The panel fills in by
   itself; if the browser cannot come back, paste the address it landed on.
6. More accounts: the gear, **Aggiungi un altro account**. The menu at the top switches.

The app must be **In production** on its consent screen (as for Mail), or Google ends the access
after 7 days. The Drive scope (`auth/drive`) is a restricted one: for your own app with your own
accounts that only means the "not verified" screen at sign-in.

## Install

```sh
orca plugin install souhaibothmani/drive-orca --ref main
```

Then enable it in Orca's Settings, Plugins, and approve what it asks for: its own storage and its
own secrets. Update later with `orca plugin update --all` (or `update-plugin`).

## Privacy

- Only Google: `oauth2.googleapis.com` (sign-in, renewal, and revoke when you remove an account),
  `www.googleapis.com` (Drive) and Drive's preview images.
- The client secret and each account's refresh token live only in Orca's secrets (the system
  keychain). With no keychain the panel refuses to save them. Access tokens stay in memory.
- Nothing of your files is written to disk, but what you download (to Download) and what you copy
  (a copy in the system temp folder, deleted the next day).
- Removing an account revokes its access at Google too.
- Nothing personal goes to the plugin log: no token, no file name, no e-mail.

## Develop

```sh
orca plugin test .                       # unit tests (node:test)
orca plugin validate .                   # the manifest as Orca loads it
python3 -m http.server 8792 --bind 127.0.0.1 --directory .
CHROME=/path/to/chrome-headless-shell node dev/check.mjs out/   # the real panel on dev/mock.js
```

- `src/worker.ts`: sign-in, tokens, the Drive calls, downloads, the clipboard, uploads.
- `src/oauth.ts`: Google OAuth with PKCE and the loopback redirect.
- `src/drive.ts`: the query of each list and Drive's answers as rows (pure).
- `src/clip.ts`, `panel/keep.js`: the same files as in the other plugins of this set.
- `panel/logic.js`: sizes, dates, the folder path, where a drop goes (pure).
- `dev/mock.js` stands in for Orca and the worker, with invented data.

Type check: `tsc -p .` after `orca plugin types .` (writes `.orca/types`).
