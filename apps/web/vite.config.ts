import { defineConfig, loadEnv } from "vite";
import { resolve } from "node:path";

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, resolve(import.meta.dirname, "../.."), "");
  return {
    server: {
      proxy: { "/api": { target: `http://127.0.0.1:${PORT || "3000"}` } },
    },
  };
});
