import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { resolve } from "node:path";

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, resolve(import.meta.dirname, "../.."), "");
  return {
    plugins: [
      VitePWA({
        injectRegister: "script",
        manifest: false,
        workbox: {
          clientsClaim: true,
          globPatterns: ["**/*.{js,css,html,png,webmanifest}"],
          navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        },
      }),
    ],
    server: {
      proxy: { "/api": { target: `http://127.0.0.1:${PORT || "3000"}` } },
    },
  };
});
