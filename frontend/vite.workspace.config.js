import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// A separate local entry never loads restaurant sessions or production API clients.
export default defineConfig({
  plugins: [
    react(),
    {
      name: "workspace-entry",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === "/" || req.url?.startsWith("/workspace"))
            req.url = "/workspace.html";
          next();
        });
      },
    },
  ],
  server: { host: "127.0.0.1", port: 5180, strictPort: true },
  build: {
    outDir: "dist-workspace",
    rollupOptions: { input: "workspace.html" },
  },
});
