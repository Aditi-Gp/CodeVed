import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

const pages = ["index", "login&register", "compiler", "dashboard", "editor", "problemdetails", "problemlist"];
const routes = new Set(pages.slice(1).map(page => `/${page}`));

export default defineConfig({
  appType: "mpa",
  plugins: [
    react(),
    {
      name: "extensionless-html-routes",
      enforce: "post",
      configurePreviewServer(server) {
        server.middlewares.use((req, _res, next) => {
          const path = req.url?.split("?", 1)[0];
          if (routes.has(path)) req.url = `${path}/${req.url.slice(path.length)}`;
          next();
        });
      },
      generateBundle(_, bundle) {
        for (const [fileName, output] of Object.entries(bundle)) {
          if (output.type !== "asset" || !fileName.endsWith(".html") || fileName === "index.html") {
            continue;
          }

          const route = fileName.slice(0, -".html".length);
          this.emitFile({
            type: "asset",
            fileName: `${route}/index.html`,
            source: output.source,
          });
          delete bundle[fileName];
        }
      },
    },
  ],
  build: {
    rollupOptions: {
      input: Object.fromEntries(pages.map(page => [page, resolve(__dirname, `${page}.html`)])),
    },
  },
});
