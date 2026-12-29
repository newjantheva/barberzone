import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { defineConfig } from "vitest/config";

// `--mode preview` builds one HTML file that runs without a server, on example data.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === "preview" ? [viteSingleFile()] : [])],
  build: { outDir: mode === "preview" ? "dist/preview" : "dist/web", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:3000", "/foto": "http://localhost:3000" } },
  test: { include: ["tests/**/*.test.ts"] },
}));
