import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const backend = "http://127.0.0.1:5000";
const proxy = { "/api": backend, "/sse": backend };
export default defineConfig({
  resolve: {
    alias: {
      "@foodmart/shared/api": fileURLToPath(
        new URL("../../packages/shared/src/utils/api.ts", import.meta.url),
      ),
    },
    dedupe: ["react", "react-dom"],
  },
  // Static clients use same-origin HTTP; do not copy server environment variables into browser bundles.
  define: {
    "process.env.NEXT_PUBLIC_USE_SAME_ORIGIN_PROXY": JSON.stringify("true"),
    "process.env.NEXT_PUBLIC_APP_ROLE": JSON.stringify("partner"),
  },
  server: { proxy },
  preview: { proxy },
});
