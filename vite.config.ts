import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import type { UserConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

/**
 * Build target. The default is the Cloudflare Worker (`npm run build`,
 * `npm run dev`, CI). The Vercel preview (`npm run build:vercel`, which sets
 * STORE_TARGET, or any build Vercel itself runs, which sets VERCEL) drops the
 * Cloudflare Vite plugin, points the server bundle at `server/app.ts` and
 * aliases `cloudflare:sockets` to the Node stand-in. `react-router.config.ts`
 * makes the same decision to add the Vercel preset.
 */
const isVercelTarget = process.env.STORE_TARGET === "vercel" || process.env.VERCEL !== undefined;

/** `npm run build:node`: the same app as Vercel's, as one ordinary Node server. */
const isNodeTarget = process.env.STORE_TARGET === "node";
const runsOnNode = isVercelTarget || isNodeTarget;

async function getAvailablePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") {
          resolve(address.port);
        } else {
          reject(new Error("Unable to find an available port"));
        }
      });
    });
  });
}

export default defineConfig(async (): Promise<UserConfig> => ({
  // Vercel Web Analytics loads a script that only Vercel serves.
  define: { __ON_VERCEL__: JSON.stringify(isVercelTarget) },
  worker: {
    // Tesseract resolves its language by the fixed eng.traineddata.gz basename.
    // Keep the content hash in the directory so updates still bust caches.
    rolldownOptions: { output: { assetFileNames: "assets/ocr/[hash]/[name][extname]" } },
  },
  server: {
    // Bind all interfaces so the sandboxed dev server is reachable via the live preview proxy.
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  ...(runsOnNode
    ? {
        // Custom server entrypoint: the Hono API + React Router handler in
        // server/app.ts replaces React Router's default server entry. React
        // Router 8 reads it from the `ssr` environment (and copies it into each
        // per-bundle `ssr_*` environment the Vercel preset creates).
        environments: {
          ssr: {
            build: {
              rollupOptions: { input: isNodeTarget ? "./server/node.ts" : "./server/app.ts" },
            },
            // Bundle dependencies instead of leaving them in node_modules. The
            // function otherwise parses thousands of files on every cold start,
            // MUI alone being two thirds of it: 1,500 ms of CPU against 215 ms.
            resolve: { noExternal: true },
          },
        },
        resolve: {
          alias: {
            "cloudflare:sockets": fileURLToPath(
              new URL("./server/shims/cloudflare-sockets.node.ts", import.meta.url),
            ),
          },
        },
      }
    : {}),
  plugins: [
    ...(runsOnNode
      ? []
      : [
          cloudflare({
            // wrangler.production.toml for the live site; wrangler.toml otherwise.
            configPath: process.env.WRANGLER_CONFIG,
            inspectorPort: await getAvailablePort(),
            viteEnvironment: { name: "ssr" },
          }),
        ]),
    reactRouter(),
    // Tailwind v4: the design system lives in app/app.css as `@theme` tokens, so
    // a colour or a font is changed in one place and every route follows. It also
    // replaces MUI on public routes, which is where most of the JS budget went.
    tailwindcss(),
    tsconfigPaths(),
  ],
}));
