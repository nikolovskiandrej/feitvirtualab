// Minimal declarations for the few Node APIs the browser tests use (the project has no @types/node).
declare module 'node:fs' {
  export function readFileSync(path: string, enc: 'utf8'): string;
  export function readFileSync(path: string): Uint8Array;
  export function writeFileSync(path: string, data: string | Uint8Array): void;
  export function mkdirSync(path: string, opts?: { recursive?: boolean }): void;
  export function existsSync(path: string): boolean;
  export function statSync(path: string): { mtimeMs: number; size: number; isDirectory(): boolean; isFile(): boolean };
  export function readdirSync(path: string, opts: { withFileTypes: true }): Array<{ name: string; isDirectory(): boolean }>;
  export function readdirSync(path: string, opts: { recursive: true }): string[];
  export function readdirSync(path: string): string[];
}
declare module 'node:path' {
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
  export function dirname(p: string): string;
  export function basename(p: string): string;
}
declare module 'node:url' {
  export function fileURLToPath(u: string | URL): string;
  export function pathToFileURL(p: string): URL;
}
declare module 'node:module' {
  export function createRequire(u: string | URL): { resolve(id: string): string };
}
// eslint-disable-next-line no-var
declare var process: { cwd(): string; env: Record<string, string | undefined> };
declare module 'node:crypto' {
  export function createHash(alg: 'sha256'): { update(data: Uint8Array | string): { digest(enc: 'hex'): string } };
}
// eslint-disable-next-line no-var
declare var Buffer: { from(data: string, encoding: 'base64' | 'utf8'): Uint8Array };
