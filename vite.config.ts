import { env } from "node:process";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

// Keep local credential-bearing paths out of Miniflare explorer traces.
env.X_LOCAL_EXPLORER = "false";
env.X_LOCAL_OBSERVABILITY = "false";

export default defineConfig({
  publicDir: "docs",
  plugins: [cloudflare()],
});
