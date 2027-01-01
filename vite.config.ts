import { defineConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { resolve } from "path";

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [
    svelte({
      preprocess: [vitePreprocess()],
    }),
  ],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  // prevent vite from obscuring rust errors
  clearScreen: false,
  // tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      // Prevents Vite from locking/clashing with Cargo while it
      // compiles Rust dependencies, which throws a fatal
      // "EBUSY: resource busy or locked" error if the build
      // directory is watched by the frontend bundler.
      ignored: ["**/src-tauri/**"],
    },
  },
  // to make use of `TAURI_DEBUG` and other env variables
  // https://tauri.studio/v1/api/config#buildconfig.beforedevcommand
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2022",
    // don't minify for debug builds
    minify: !process.env.TAURI_DEBUG ? "esbuild" : false,
    // produce sourcemaps for debug builds
    sourcemap: !!process.env.TAURI_DEBUG,
    // Make sure both main app and read-only window HTML are emitted in production
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        cardDetailsReadOnly: resolve(import.meta.dirname, "card-details-read-only.html"),
      },
    },
  },
}));
