import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @stellar/stellar-sdk needs Buffer and `global` in the browser (see src/polyfill.ts).
export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  resolve: { alias: { buffer: "buffer/" } },
  server: { port: Number(process.env.MOCHLOS_WEB_PORT ?? 5190), fs: { allow: ["../.."] } },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
