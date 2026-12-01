import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { createServer } from "node:net";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import type { UserConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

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
  server: {
    // Bind all interfaces so the sandboxed dev server is reachable via the live preview proxy.
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  plugins: [
    cloudflare({
      inspectorPort: await getAvailablePort(),
      viteEnvironment: { name: "ssr" },
    }),
    reactRouter(),
    // Tailwind v4: the design system lives in app/app.css as `@theme` tokens, so
    // a colour or a font is changed in one place and every route follows. It also
    // replaces MUI on public routes, which is where most of the JS budget went.
    tailwindcss(),
    tsconfigPaths(),
  ],
}));
