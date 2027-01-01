/** One saved web login, as the browser that had it stored it. */
type BrowserSourcePassword = {
  origin: string
  username: string
  password: string
  createdAt?: number
}

/** What a server read from one of its own browsers, for the vault a paired desktop keeps. */
export type BrowserSourcePasswordsResult =
  | { ok: true; rows: BrowserSourcePassword[]; undecryptable: number }
  | { ok: false; message: string }
