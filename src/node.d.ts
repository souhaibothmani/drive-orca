// The few Node built-ins the worker uses (it runs in Orca's Node plugin host). Types only, so the
// repo needs no @types/node.
interface Buffer extends Uint8Array {
  toString(encoding?: 'utf8' | 'base64' | 'latin1' | 'hex'): string
}
declare const Buffer: {
  from(data: string | Uint8Array | ArrayBuffer, encoding?: 'utf8' | 'base64' | 'latin1'): Buffer
  byteLength(data: string): number
  concat(chunks: Uint8Array[]): Buffer
}

declare const process: { platform: string; env: Record<string, string | undefined> }

declare module 'node:crypto' {
  export function randomBytes(size: number): Buffer
  export function createHash(algorithm: 'sha256'): { update(data: string): { digest(): Buffer } }
}

declare module 'node:http' {
  export interface IncomingMessage {
    url?: string
  }
  export interface ServerResponse {
    writeHead(status: number, headers?: Record<string, string>): ServerResponse
    end(body?: string): void
  }
  export interface Server {
    listen(port: number, host: string, done: () => void): Server
    once(event: 'error', listener: (error: Error) => void): Server
    on(event: 'error', listener: (error: Error) => void): Server
    address(): { port: number } | string | null
    close(): void
    unref(): Server
  }
  export function createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server
}

declare module 'node:child_process' {
  /** clip.ts: text on stdin, the answer on stdout. */
  export function spawn(
    file: string,
    args: string[],
    options: { stdio: ['pipe', 'pipe', 'ignore']; env?: Record<string, string | undefined> }
  ): {
    stdin: { end(data: string): void; on(event: 'error', listener: (error: Error) => void): void } | null
    stdout: { on(event: 'data', listener: (chunk: unknown) => void): void } | null
    on(event: 'error', listener: (error: Error) => void): void
    on(event: 'close', listener: (code: number | null) => void): void
    kill(): void
  }
}

declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}

declare module 'node:fs/promises' {
  export function mkdir(path: string, options: { recursive: boolean; mode?: number }): Promise<string | undefined>
  export function writeFile(path: string, data: Uint8Array | string, options?: { mode?: number; flag?: string }): Promise<void>
  export function readdir(path: string): Promise<string[]>
  export function rm(path: string, options: { recursive: boolean; force: boolean }): Promise<void>
  export function stat(path: string): Promise<{ mtimeMs: number }>
  export function open(path: string, flags: 'wx'): Promise<{ write(data: Uint8Array): Promise<unknown>; close(): Promise<void> }>
  export function unlink(path: string): Promise<void>
}

declare module 'node:path' {
  export function join(...parts: string[]): string
}
