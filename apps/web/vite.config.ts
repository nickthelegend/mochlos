import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

// @stellar/stellar-sdk needs Buffer and `global` in the browser (see src/polyfill.ts).
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  define: { global: "globalThis" },
  resolve: { alias: { buffer: "buffer/" } },
  // `pnpm dev`: the API comes from a second terminal running `pnpm start` on MOCHLOS_PORT, from .env or the environment
  server: { port: Number(process.env.MOCHLOS_WEB_PORT ?? 5290), fs: { allow: ["../.."] }, proxy: { "/api": `http://127.0.0.1:${loadEnv(mode, REPO, "MOCHLOS_PORT").MOCHLOS_PORT || 5260}` } },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
}));
