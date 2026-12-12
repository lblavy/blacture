import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { createEpubFixture } from "../fixtures/epub-format.ts";
import { createMobiFixture } from "../fixtures/mobi-format.ts";
import { fixturePdf } from "../fixtures/pdf-format.ts";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";

let server: PreviewServer;
let browser: Browser;
let origin: string;

before(async () => {
  const headers = await readFile(
    new URL("../../public/_headers", import.meta.url),
    "utf8",
  );
  const csp = /^\s*Content-Security-Policy: (.+)$/mu.exec(headers)?.[1];
  assert.ok(csp);
  server = await preview({
    build: { outDir: process.env.BLACTURE_TEST_BUILD_DIR ?? "dist" },
    preview: {
      host: "127.0.0.1",
      port: 0,
      headers: { "Content-Security-Policy": csp.trim() },
    },
  });
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== "string");
  origin = `http://127.0.0.1:${address.port}`;
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

const formats = [
  {
    ext: "epub",
    type: "application/epub+zip",
    bytes: () => createEpubFixture(),
    title: "Les chemins du verger",
    text: /道/u,
  },
  {
    ext: "mobi",
    type: "application/x-mobipocket-ebook",
    bytes: () => createMobiFixture(),
    title: "Un récit synthétique",
    text: "Élan du récit.",
  },
  {
    ext: "pdf",
    type: "application/pdf",
    bytes: () => fixturePdf(),
    title: "Chroniques du jardin",
    text: /dans le meme paragraphe/u,
  },
];

for (const { ext, type, bytes, title, text } of formats) {
  test(`Chrome importe un ${ext.toUpperCase()} hors ligne et le lit en vue étroite`, async (t) => {
    const context = await browser.newContext({
      viewport: { width: 360, height: 760 },
      isMobile: true,
      hasTouch: true,
    });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(origin);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await chooseImport(page, {
      name: `ouvrage.${ext}`,
      mimeType: type,
      buffer: Buffer.from(bytes()),
    });
    const status = page.locator("#import-status");
    const opener = bookOpener(page, title);
    try {
      await opener.click();
    } catch (error) {
      throw new Error(`Import ${ext}: ${await status.textContent()}`, {
        cause: error,
      });
    }
    const passage = page.locator("#fragment-preview").getByText(text).first();
    await passage.waitFor();
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    );
    await page.reload();
    await passage.waitFor();
  });
}

test("Chrome explique l’échec d’un PDF sans texte et garde la bibliothèque intacte", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 760 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await chooseImport(page, {
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(fixturePdf({ text: false })),
  });
  const status = page.locator("#import-status");
  await status
    .filter({ hasText: /texte exploitable|texte sélectionnable/u })
    .waitFor();
  assert.equal(
    await page.locator("#catalog [data-book-action='open']").count(),
    0,
  );
  assert.ok(
    await page
      .getByRole("button", { name: "Importer", exact: true })
      .isEnabled(),
  );
});
