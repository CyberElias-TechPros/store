/**
 * An R2-shaped bucket backed by the filesystem, for the Vercel preview.
 *
 * `env.MEDIA` is an R2 binding on Cloudflare; on Vercel there is no binding, so
 * uploads land under `/tmp` next to the preview database and share its
 * lifetime: visible while the function instance is warm, gone on the next cold
 * start. Only the calls the app makes are implemented (`get`, `put`, `head`,
 * `delete`). Production media is R2 behind the Cloudflare Worker.
 */

import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import { Readable } from "node:stream";
import { r2Fetch, type R2S3Config } from "./r2-s3";

type PutValue = ArrayBuffer | ArrayBufferView | Blob | ReadableStream | string | null;

interface StoredMetadata {
  contentType?: string;
}

class FsR2Object {
  constructor(
    readonly key: string,
    readonly size: number,
    readonly etag: string,
    readonly uploaded: Date,
    readonly httpMetadata: StoredMetadata | undefined,
    private readonly path: string,
  ) {}

  get body(): ReadableStream {
    return Readable.toWeb(createReadStream(this.path)) as unknown as ReadableStream;
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    const bytes = readFileSync(this.path);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }

  async text(): Promise<string> {
    return readFileSync(this.path, "utf8");
  }

  async blob(): Promise<Blob> {
    return new Blob([await this.arrayBuffer()], { type: this.httpMetadata?.contentType });
  }

  async json(): Promise<unknown> {
    return JSON.parse(await this.text());
  }

  writeHttpMetadata(headers: Headers): void {
    for (const [name, value] of Object.entries(this.httpMetadata ?? {})) {
      if (value !== undefined) headers.set(name, value);
    }
  }
}

async function toArrayBuffer(value: PutValue): Promise<ArrayBuffer> {
  if (value === null) return new ArrayBuffer(0);
  if (typeof value === "string") return new TextEncoder().encode(value).buffer as ArrayBuffer;
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
  }
  if (value instanceof Blob) return value.arrayBuffer();
  return new Response(value).arrayBuffer();
}

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

class R2BufferObject extends FsR2Object {
  constructor(
    key: string,
    private readonly buf: Buffer,
    etag: string,
    contentType: string | undefined,
  ) {
    super(key, buf.byteLength, etag, new Date(), { contentType }, "");
  }

  override get body(): ReadableStream {
    const buf = this.buf;
    return new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(buf));
        controller.close();
      },
    });
  }

  override async arrayBuffer(): Promise<ArrayBuffer> {
    return this.buf.buffer.slice(
      this.buf.byteOffset,
      this.buf.byteOffset + this.buf.byteLength,
    ) as ArrayBuffer;
  }

  override async text(): Promise<string> {
    return this.buf.toString("utf8");
  }
}

class FsBucket {
  constructor(
    private readonly root: string,
    private readonly r2?: R2S3Config,
    private readonly requirePersistent = false,
  ) {}

  private pathFor(key: string): string {
    const target = join(this.root, key);
    if (!target.startsWith(this.root + sep)) throw new Error(`Invalid object key: ${key}`);
    return target;
  }

  private describe(key: string, path: string): FsR2Object | null {
    if (!existsSync(path)) return null;
    const stats = statSync(path);
    let httpMetadata: StoredMetadata | undefined;
    try {
      httpMetadata = JSON.parse(readFileSync(`${path}.meta.json`, "utf8")) as StoredMetadata;
    } catch {
      httpMetadata = undefined;
    }
    return new FsR2Object(
      key,
      stats.size,
      `"${stats.size.toString(16)}-${stats.mtimeMs}"`,
      stats.mtime,
      httpMetadata,
      path,
    );
  }

  async get(key: string): Promise<FsR2Object | null> {
    const r2 = this.r2;
    if (r2) {
      const res = await r2Fetch(r2, "GET", key);
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      const ct = res.headers.get("content-type") ?? undefined;
      return new R2BufferObject(key, buf, res.headers.get("etag") ?? "r2", ct);
    }
    return this.requirePersistent ? null : this.describe(key, this.pathFor(key));
  }

  async head(key: string): Promise<FsR2Object | null> {
    const r2 = this.r2;
    if (r2) {
      const res = await r2Fetch(r2, "HEAD", key);
      if (!res.ok) return null;
      const size = Number(res.headers.get("content-length") ?? 0);
      const ct = res.headers.get("content-type") ?? undefined;
      return new FsR2Object(
        key,
        size,
        res.headers.get("etag") ?? "r2",
        new Date(),
        { contentType: ct },
        "",
      );
    }
    return this.requirePersistent ? null : this.describe(key, this.pathFor(key));
  }

  async put(
    key: string,
    value: PutValue,
    options: { httpMetadata?: StoredMetadata } = {},
  ): Promise<FsR2Object | null> {
    if (this.requirePersistent && !this.r2)
      throw new Error("Persistent media storage is required.");
    const bytes = await toArrayBuffer(value);
    const r2 = this.r2;
    if (r2) {
      const buf = Buffer.from(bytes);
      const res = await r2Fetch(r2, "PUT", key, buf, options.httpMetadata?.contentType);
      if (!res.ok) {
        throw new Error(`R2 PUT failed (${res.status}): ${await res.text().catch(() => "")}`);
      }
      return new FsR2Object(key, buf.byteLength, "r2", new Date(), options.httpMetadata, "");
    }
    const path = this.pathFor(key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(bytes));
    writeFileSync(
      `${path}.meta.json`,
      JSON.stringify({ contentType: options.httpMetadata?.contentType ?? DEFAULT_CONTENT_TYPE }),
    );
    return this.describe(key, path);
  }

  async delete(...keys: string[]): Promise<void> {
    const r2 = this.r2;
    if (r2) {
      for (const key of keys) {
        await r2Fetch(r2, "DELETE", key).catch(() => {});
      }
      return;
    }
    if (this.requirePersistent) return;
    for (const key of keys) {
      const path = this.pathFor(key);
      for (const candidate of [path, `${path}.meta.json`]) {
        if (existsSync(candidate)) unlinkSync(candidate);
      }
    }
  }
}

/** The object to expose as `env.MEDIA`, rooted at `directory`. */
export function openPreviewBucket(
  directory: string,
  opts: { r2?: R2S3Config; requirePersistent?: boolean } = {},
): unknown {
  if (!opts.r2 && !opts.requirePersistent) mkdirSync(directory, { recursive: true });
  return new FsBucket(directory, opts.r2, opts.requirePersistent);
}
