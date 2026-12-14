import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwind()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    cors: false,
    headers: {
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.aws/**",
        "**/.codex/**",
        "**/session-*.token",
        "**/nightshift.sqlite*",
      ],
    },
    proxy: {
      "/api/": {
        target: "http://127.0.0.1:4318",
        changeOrigin: false,
        xfwd: false,
      },
    },
  },
});
