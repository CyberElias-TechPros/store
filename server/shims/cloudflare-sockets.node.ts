/**
 * Node stand-in for `cloudflare:sockets`, aliased in by `vite.config.ts` for the
 * Vercel build only. `src/modules/auth/smtp.ts` opens an implicit-TLS socket to
 * Gmail through `connect()` from `cloudflare:sockets`; on Node the same
 * conversation runs over `node:tls`. Only the surface the SMTP client uses is
 * implemented: `writable.getWriter().write()`, `readable.getReader().read()`
 * and `close()`.
 */

import { connect as tlsConnect } from "node:tls";

interface SocketAddress {
  hostname: string;
  port: number;
}

interface PreviewSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close(): void;
}

export function connect(address: SocketAddress, _options?: unknown): PreviewSocket {
  const socket = tlsConnect({
    host: address.hostname,
    port: address.port,
    servername: address.hostname,
  });

  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      socket.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
      socket.on("end", () => controller.close());
      socket.on("error", (error) => controller.error(error));
    },
    cancel() {
      socket.destroy();
    },
  });

  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      return new Promise<void>((resolve, reject) => {
        socket.write(chunk, (error) => (error ? reject(error) : resolve()));
      });
    },
  });

  return {
    readable,
    writable,
    close() {
      socket.end();
      socket.destroy();
    },
  };
}
