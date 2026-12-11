import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

/**
 * Ensures MediaPipe WASM runtimes from node_modules are copied into dist/mediapipe/wasm/
 * during static production builds (e.g., GitHub Pages) so no Express backend is needed.
 */
function copyMediaPipeWasmPlugin(): Plugin {
  let outDir = "dist";
  return {
    name: "copy-mediapipe-wasm",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const srcDir = path.resolve(
        process.cwd(),
        "node_modules/@mediapipe/tasks-vision/wasm"
      );
      if (fs.existsSync(srcDir)) {
        const destDir = path.resolve(process.cwd(), outDir, "mediapipe/wasm");
        fs.mkdirSync(destDir, { recursive: true });
        for (const entry of fs.readdirSync(srcDir)) {
          if (!entry.endsWith(".wasm") && !entry.endsWith(".js")) continue;
          fs.copyFileSync(path.join(srcDir, entry), path.join(destDir, entry));
        }
      }

      // Never publish private AI Studio session screenshots/uploads into static dist/
      const privateUploadsDir = path.resolve(process.cwd(), outDir, "assets/aistudio");
      if (fs.existsSync(privateUploadsDir)) {
        fs.rmSync(privateUploadsDir, { recursive: true, force: true });
      }

      // Disable Jekyll processing on GitHub Pages
      fs.writeFileSync(path.resolve(process.cwd(), outDir, ".nojekyll"), "");
    },
  };
}

const rawBasePath = (process.env.BASE_PATH || "/").trim() || "/";
const withLeadingSlash = rawBasePath.startsWith("/") ? rawBasePath : `/${rawBasePath}`;
const basePath = withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;

export default defineConfig({
  // GitHub Pages serves the site from /<repo>/; the Pages workflow sets BASE_PATH to match.
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    copyMediaPipeWasmPlugin(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png", "pwa-192x192.png", "pwa-512x512.png"],
      manifest: {
        id: basePath,
        name: "Beauty AI Consultant",
        short_name: "Beauty AI",
        description:
          "Phân tích tông da CIELAB trên trình duyệt, thử màu son Kubelka–Munk và chọn mỹ phẩm hợp da.",
        theme_color: "#F5F4F0",
        background_color: "#F5F4F0",
        display: "standalone",
        start_url: basePath,
        scope: basePath,
        lang: "vi",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Precache app shell and bundled UI assets; keep large MediaPipe WASM/model lazy-cached on demand
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2}"],
        globIgnores: ["**/mediapipe/**", "**/assets/aistudio/**"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: `${basePath}index.html`,
        runtimeCaching: [
          {
            urlPattern: /\/mediapipe\/.*\.(?:wasm|task|js)$/i,
            handler: "CacheFirst",
            options: {
              cacheName: "beauty-ai-mediapipe-v1",
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "beauty-ai-google-fonts-css",
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "beauty-ai-google-fonts-files",
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: "module",
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("@mediapipe/tasks-vision")) return "mediapipe-vendor";
          if (
            id.includes("recharts") ||
            id.includes("d3-") ||
            id.includes("victory-vendor") ||
            id.includes("redux") ||
            id.includes("immer")
          ) {
            return "charts-vendor";
          }
          if (id.includes("lucide-react")) return "icons-vendor";
          if (
            id.includes("react-dom") ||
            id.includes("/react/") ||
            id.includes("scheduler") ||
            id.includes("use-sync-external-store")
          ) {
            return "react-vendor";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
});
