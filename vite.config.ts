import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { toHtml } from "hast-util-to-html";
import { modelDirectory } from "./src/reader/semantic-model-manifest.ts";

const project = import.meta.dirname;
const publicDirectory = resolve(project, "public");
const workerName = "service-worker.js";
const { version } = JSON.parse(
  readFileSync(resolve(project, "package.json"), "utf8"),
) as { version: string };

function demoSite(): Plugin {
  const demo = resolve(project, "demo");
  return {
    name: "blacture-demo",
    apply: (_config, { mode }) => mode === "demo",
    config: () => ({
      build: { outDir: "dist-demo" },
      define: { "import.meta.env.VITE_DRIVE_CLIENT_ID": '""' },
    }),
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html
          .replace("/src/main.ts", "/src/demo-entry.ts")
          .replace("<title>Blacture</title>", "<title>Blacture · Démo</title>")
          .replace("./manifest.webmanifest", "./demo.webmanifest"),
    },
    buildStart() {
      for (const book of ["mer", "ile", "tour"]) {
        const markdown = readFileSync(resolve(demo, book + ".md"), "utf8");
        const source = markdown.replace(
          /\(images\/(im-?\d+\.jpg)\)/gu,
          (_, name: string) => {
            const image = readFileSync(resolve(demo, "images", name));
            return "(data:image/jpeg;base64," + image.toString("base64") + ")";
          },
        );
        this.emitFile({
          type: "asset",
          fileName: "demo/" + book + ".md",
          source,
        });
      }
      const manifest = readFileSync(
        resolve(publicDirectory, "manifest.webmanifest"),
        "utf8",
      );
      this.emitFile({
        type: "asset",
        fileName: "demo.webmanifest",
        source: manifest.replaceAll('"Blacture"', '"Blacture Démo"'),
      });
    },
    writeBundle({ dir }) {
      if (!dir) return;
      const headers = readFileSync(resolve(publicDirectory, "_headers"), "utf8")
        .replace(
          "frame-src https://accounts.google.com/gsi/",
          "frame-src 'none'",
        )
        .replace(
          / https:\/\/(?:accounts\.google\.com|www\.googleapis\.com)[^ ;\r\n]*/gu,
          "",
        );
      writeFileSync(resolve(dir, "_headers"), headers);
    },
  };
}

function bindPrecache(): Plugin {
  return {
    name: "blacture-bind-precache",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const worker = bundle[workerName];
      if (!worker || worker.type !== "chunk")
        this.error("Missing compiled service worker");
      const files = new Map<string, string | Uint8Array>();
      for (const item of Object.values(bundle)) {
        files.set(
          item.fileName,
          item.type === "asset" ? item.source : item.code,
        );
      }
      const staticFiles = readdirSync(publicDirectory, {
        recursive: true,
        withFileTypes: true,
      });
      for (const entry of staticFiles) {
        if (!entry.isFile()) continue;
        const path = resolve(entry.parentPath, entry.name);
        const name = path
          .slice(publicDirectory.length + 1)
          .replaceAll("\\", "/");
        if (name === "_headers") continue;
        files.set(name, readFileSync(path));
      }
      const hash = createHash("sha256");
      const precache = [...files.keys()].sort();
      for (const file of precache) {
        hash.update(file).update("\0").update(files.get(file)!).update("\0");
      }
      worker.code = worker.code
        .replace(
          "__BLACTURE_CACHE_REVISION__",
          JSON.stringify(hash.digest("hex")),
        )
        .replace(
          "__BLACTURE_PRECACHE__",
          JSON.stringify(
            precache.filter(
              (file) =>
                file !== workerName && !file.startsWith(`${modelDirectory}/`),
            ),
          ),
        );
    },
  };
}

const applicationVersion: Plugin = {
  name: "blacture-application-version",
  transformIndexHtml: (html) =>
    html.replace("__BLACTURE_VERSION__", version.replace(/\.0$/u, "")),
};

const securityDocument: Plugin = {
  name: "blacture-security-document",
  transformIndexHtml(html) {
    if (!html.includes("__BLACTURE_SECURITY_CONTENT__")) return html;
    const markdown = readFileSync(resolve(project, "SECURITY.md"), "utf8");
    const processor = unified().use(remarkParse).use(remarkRehype);
    return html.replace("__BLACTURE_SECURITY_CONTENT__", () =>
      toHtml(processor.runSync(processor.parse(markdown))),
    );
  },
};

const requireDriveForRelease: Plugin = {
  name: "blacture-require-drive-for-release",
  apply: "build",
  configResolved({ mode, env }) {
    if (mode !== "release") return;
    if (!env.PROD)
      throw new Error("Le build de déploiement requiert NODE_ENV=production.");
    if (
      !/^[\w-]+\.apps\.googleusercontent\.com$/u.test(
        env.VITE_DRIVE_CLIENT_ID ?? "",
      )
    )
      throw new Error(
        "Le build de déploiement requiert VITE_DRIVE_CLIENT_ID (client OAuth Web public). Configurez-le dans .env.release.local.",
      );
  },
};

export default defineConfig({
  base: "./",
  // The Markdown entity decoder provides a DOM-free export for Web Workers.
  resolve: {
    conditions: ["module", "worker", "browser", "development|production"],
  },
  plugins: [
    demoSite(),
    requireDriveForRelease,
    applicationVersion,
    securityDocument,
    bindPrecache(),
  ],
  worker: { format: "es" },
  build: {
    rolldownOptions: {
      input: {
        app: resolve(project, "index.html"),
        security: resolve(project, "security/index.html"),
        "service-worker": resolve(project, "src/service-worker.ts"),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === "service-worker"
            ? workerName
            : "assets/[name]-[hash].js",
      },
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "jsdom",
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      thresholds: {
        lines: 90,
        branches: 85,
        "src/domain/**/*.ts": { lines: 95 },
        "src/import/**/*.ts": { lines: 95 },
        "src/storage.ts": { lines: 95 },
      },
    },
  },
});
