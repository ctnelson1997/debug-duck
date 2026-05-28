import path from 'node:path';
import fs from 'node:fs/promises';

export interface Storage {
  /** Persist a blob and return the canonical storage key. */
  put(key: string, buffer: Buffer): Promise<void>;
  /** Read a blob back. Throws when missing. */
  get(key: string): Promise<Buffer>;
  /** Best-effort delete. No-op if the blob isn't there. */
  delete(key: string): Promise<void>;
}

/**
 * Local filesystem storage. Keys are treated as relative POSIX paths under
 * `baseDir`. Designed to be swapped for an S3 implementation later without
 * touching the routes that use it.
 */
export class LocalDiskStorage implements Storage {
  constructor(public readonly baseDir: string) {}

  private resolve(key: string): string {
    const target = path.resolve(this.baseDir, key);
    const base = path.resolve(this.baseDir);
    if (!target.startsWith(base + path.sep) && target !== base) {
      throw new Error(`refusing to resolve outside storage root: ${key}`);
    }
    return target;
  }

  async put(key: string, buffer: Buffer): Promise<void> {
    const target = this.resolve(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, buffer);
  }

  async get(key: string): Promise<Buffer> {
    return fs.readFile(this.resolve(key));
  }

  async delete(key: string): Promise<void> {
    try {
      await fs.unlink(this.resolve(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
}

/** In-memory storage for tests — never persists to disk. */
export class MemoryStorage implements Storage {
  private readonly bucket = new Map<string, Buffer>();

  async put(key: string, buffer: Buffer): Promise<void> {
    this.bucket.set(key, Buffer.from(buffer));
  }

  async get(key: string): Promise<Buffer> {
    const v = this.bucket.get(key);
    if (!v) throw new Error(`no such object: ${key}`);
    return v;
  }

  async delete(key: string): Promise<void> {
    this.bucket.delete(key);
  }

  size(): number {
    return this.bucket.size;
  }
}

const TEXT_PREFIXES = ['text/'];
const TEXT_SUFFIXES = ['+json', '+xml'];
const TEXT_EXACT = new Set([
  'application/json',
  'application/javascript',
  'application/xml',
  'application/x-yaml',
  'application/yaml',
]);

export function isTextLikeMime(mime: string): boolean {
  const m = mime.toLowerCase();
  if (TEXT_PREFIXES.some((p) => m.startsWith(p))) return true;
  if (TEXT_SUFFIXES.some((s) => m.endsWith(s))) return true;
  return TEXT_EXACT.has(m);
}
