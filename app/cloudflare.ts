import { createContext } from "react-router";

declare global {
  type CloudflareEnvironment = Env;
}

export const cloudflareContext = createContext<{
  env: CloudflareEnvironment;
  ctx: ExecutionContext;
}>();
