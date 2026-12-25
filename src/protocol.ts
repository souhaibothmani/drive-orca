// What the worker and the panel say to each other. The panel never sees Google itself: the worker
// signs in, keeps the tokens, reads Drive and answers in these shapes.

export type Account = { id: string; email: string; name: string }

export type Setup = {
  /** The Google OAuth client is saved (its secret is in Orca's secrets). */
  hasApp: boolean
  clientId: string | null
  /** False when Orca cannot keep secrets in the system keychain on this computer. */
  canStore: boolean
  accounts: Account[]
  /** "Copia file" puts the file itself on the clipboard: macOS only. */
  canCopyFiles: boolean
}

/** The lists the panel shows. A folder is browsed with `folder` (and `drive` inside a shared drive). */
export type View = 'home' | 'mydrive' | 'recent' | 'shared' | 'starred' | 'drives' | 'search'

/** What a row is, for its icon. */
export type Kind = 'folder' | 'drive' | 'doc' | 'sheet' | 'slides' | 'form' | 'drawing' | 'pdf' | 'image' | 'video' | 'audio' | 'archive' | 'text' | 'file'

export type Item = {
  id: string
  name: string
  mime: string
  kind: Kind
  /** A folder, a shared drive, or a shortcut to a folder: a click goes in. */
  folder: boolean
  /** A shortcut's target (its id is then the one to open). */
  target: string | null
  /** Bytes; null for Google Docs, Sheets and Slides (they have no size) and folders. */
  size: number | null
  modified: number | null
  /** The owner's name, when it is not the account itself. */
  owner: string | null
  shared: boolean
  starred: boolean
  /** The page of the file in Drive. */
  webUrl: string | null
  thumb: boolean
  /** The shared drive the item is in, else null. */
  drive: string | null
  /** The account owns it. */
  mine: boolean
  /** What the account last did with it (Home's "Aperto da te · 11:22"); null when nothing known. */
  act: { verb: 'opened' | 'modified' | 'created' | 'uploaded'; at: number } | null
}

export type Listing = { items: Item[]; next: string | null; loadedAt: number }

export type Details = Item & {
  created: number | null
  modifiedBy: string | null
  description: string | null
  /** Google Docs, Sheets, Slides and Drawings download as this (PDF, or Excel for a sheet). */
  exportAs: { mime: string; ext: string } | null
  /** Whether this account may add files inside (a folder it can edit). */
  canAdd: boolean
}
