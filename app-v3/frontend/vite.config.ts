import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// `npm run dev` shows the pages with live reload and takes /api from a running
// app (`../dev`). API=http://localhost:8020 points it at another copy.
const api = process.env.API ?? "http://localhost:8010";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  build: { outDir: "dist", chunkSizeWarningLimit: 700 },
  server: { proxy: { "/api": api } },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
});
