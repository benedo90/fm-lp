import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig(({ mode }) => ({
  base: mode === "pwa" ? "./" : "/",
  plugins: [
    react(),
    ...(mode === "portable" ? [viteSingleFile()] : []),
    ...(mode === "pwa"
      ? [
          {
            name: "fm-lp-pwa",
            transformIndexHtml(html: string) {
              return html.replace(
                "</head>",
                `<meta name="fm-lp-shell" content="1" />
          <meta name="apple-mobile-web-app-title" content="FM LP" />
          <meta name="mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
          <link rel="manifest" href="./manifest.webmanifest" />
          <link rel="apple-touch-icon" href="./touch.png" />
        </head>`,
              );
            },
          },
        ]
      : []),
  ],
  publicDir: mode === "pwa" ? "pwa/public" : false,
  clearScreen: false,
  build: {
    outDir: mode === "portable" ? "web" : mode === "pwa" ? "dist-pwa" : "dist",
    ...(mode === "pwa"
      ? {
          target: ["safari16.4", "chrome110", "firefox118"],
          rolldownOptions: { output: { codeSplitting: false } },
        }
      : {}),
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
}));
