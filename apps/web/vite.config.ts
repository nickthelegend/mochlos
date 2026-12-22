import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @stellar/stellar-sdk needs Buffer and `global` in the browser (see src/polyfill.ts).
export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  resolve: { alias: { buffer: "buffer/" } },
  // `pnpm dev`: the API comes from a second terminal running `pnpm start` on MOCHLOS_PORT
  server: { port: Number(process.env.MOCHLOS_WEB_PORT ?? 5290), fs: { allow: ["../.."] }, proxy: { "/api": `http://127.0.0.1:${process.env.MOCHLOS_PORT ?? 5190}` } },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
