import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";

const unkernelVersion: string = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "node_modules/unkernel/package.json"), "utf8"),
).version;

const copyVirglWasmPlugin = () => ({
  name: "unkernelos-virgl-wasm",
  closeBundle() {
    const src = path.resolve(process.cwd(), "node_modules/unkernel/dist/virgl.wasm");
    const dstDir = path.resolve(process.cwd(), "dist/assets");
    if (existsSync(src)) {
      mkdirSync(dstDir, { recursive: true });
      copyFileSync(src, path.join(dstDir, "virgl.wasm"));
    }
  },
});

/** Lists the site's own files, so `src/core/offline-image.ts` can keep them all on the device. */
const fileListPlugin = () => ({
  name: "unkernelos-file-list",
  apply: "build" as const,
  generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: string }) => void }, _: unknown, bundle: Record<string, unknown>) {
    const files = Object.keys(bundle).filter((f) => f.startsWith("assets/"));
    this.emitFile({ type: "asset", fileName: "files.json", source: JSON.stringify(files) });
  },
});

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react(), tailwindcss(), copyVirglWasmPlugin(), fileListPlugin()],
  define: { __UNKERNEL_VERSION__: JSON.stringify(unkernelVersion) },
  worker: { format: "es" },
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  server: {
    // Images, caches and browser profiles live there: not sources.
    watch: { ignored: ["**/.cache/**", "**/artifacts/**"] },
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  optimizeDeps: {
    // Only lazy apps import it: found late, it would reload the page.
    include: ["uqr"],
    exclude: ["unkernel", "wland"],
  },
  build: {
    target: "esnext",
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        // Else every icon is its own request at startup.
        codeSplitting: {
          groups: [
            { name: "icons", test: /node_modules[\\/]lucide-react/ },
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "effect", test: /node_modules[\\/](effect|@effect)[\\/]/ },
          ],
        },
      },
    },
  },
});
