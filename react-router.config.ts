import type { Config } from "@react-router/dev/config";
import { vercelPreset } from "@vercel/react-router/vite";

/**
 * Same target switch as vite.config.ts: the Vercel preset (route → function
 * splitting, per-route `config` exports) is only added for the Vercel build.
 * The Cloudflare Worker stays a single server bundle.
 */
const isVercelTarget = process.env.STORE_TARGET === "vercel" || process.env.VERCEL !== undefined;

export default {
  ...(isVercelTarget ? { presets: [vercelPreset()] } : {}),
} satisfies Config;
