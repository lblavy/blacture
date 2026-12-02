import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { preview, type PreviewServer } from "vite";
import {
  addBookmarkHere,
  bookmarkPanel,
  bookmarkRows,
  openBookmarks,
} from "./bookmark-actions.ts";
import { chooseImport, recentBook } from "./library-actions.ts";
import { openOutline } from "./reader-actions.ts";

const title = "Itinéraire synthétique des signets";
const first = "La pierre plate scintille au pied du saule.";
const second = "La passerelle vibre sous les pas du promeneur.";
const last = "Les feuilles sèches s’accumulent au bord du chemin.";
const markdown = `# Le saule\n\n${first}\n\n# La passerelle\n\n${second}\n\n# Le chemin\n\n${last}`;

let server: PreviewServer;
let browser: Browser;
let origin: string;

before(async () => {
  server = await preview({
    build: { outDir: process.env.BLACTURE_TEST_BUILD_DIR ?? "dist" },
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== "string");
  origin = `http://127.0.0.1:${address.port}/`;
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function chapter(page: Page, name: string, excerpt: string) {
  await (
    await openOutline(page)
  )
    .getByRole("button", { name, exact: true })
    .tap();
  await waitForChapter(page, name);
  await page
    .locator("#fragment-preview")
    .getByText(excerpt, { exact: true })
    .waitFor();
}

async function waitForChapter(page: Page, name: string) {
  await page
    .locator('#reader-toc [aria-current="location"]')
    .getByText(name, { exact: true })
    .waitFor({ state: "attached" });
}

async function closeBookmarks(page: Page) {
  await bookmarkPanel(page).locator(":scope > summary").press("Escape");
  await bookmarkRows(page).first().waitFor({ state: "hidden" });
}

async function reopenOffline(page: Page) {
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.waitForFunction(
    () => !navigator.onLine && Boolean(navigator.serviceWorker.controller),
  );
  const card = recentBook(page, title);
  const link = card.getByRole("button", { name: title, exact: true });
  await link.waitFor();
  assert.equal(
    await card
      .getByRole("button", { name: /^(Reprendre|Continuer ma progression)/u })
      .count(),
    0,
  );
  await link.tap();
}

test("Chrome touch keeps independently named bookmarks and removes one offline across reopening", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 720 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(markdown),
  });
  await page.getByRole("button", { name: title, exact: true }).tap();
  await page
    .locator("#fragment-preview")
    .getByText(first, { exact: true })
    .waitFor();
  assert.equal(
    await bookmarkPanel(page).locator(":scope > summary").count(),
    1,
  );
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);

  await chapter(page, "La passerelle", second);
  const signets = await openBookmarks(page);
  const addHere = signets.getByRole("button", {
    name: "Ajouter un signet ici",
    exact: true,
  });
  await addHere.getByText(second, { exact: false }).waitFor({ timeout: 2000 });
  assert.ok(
    await addHere.evaluate((button) => {
      const list = document.querySelector("#reader-bookmark-list")!;
      return (
        list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING
      );
    }),
  );
  await addBookmarkHere(page, second);
  const toggle = bookmarkPanel(page).locator(":scope > summary");
  const bounds = await toggle.boundingBox();
  assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44);
  const panel = await bookmarkPanel(page)
    .locator("#reader-bookmarks-panel")
    .boundingBox();
  assert.ok(
    panel &&
      panel.x >= 0 &&
      panel.x + panel.width <= 320 &&
      panel.y + panel.height <= 720,
  );
  await closeBookmarks(page);
  await chapter(page, "Le saule", first);
  await addBookmarkHere(page, first);
  const excerpts = await bookmarkRows(page).allTextContents();
  assert.equal(excerpts.length, 2);
  assert.ok(excerpts[0]?.includes(first) && excerpts[1]?.includes(second));
  await closeBookmarks(page);
  await chapter(page, "Le chemin", last);
  await page.getByRole("button", { name: "Retour à la bibliothèque" }).tap();
  await page.close();

  const reopened = await context.newPage();
  await reopenOffline(reopened);
  await waitForChapter(reopened, "Le chemin");
  await openBookmarks(reopened);
  await bookmarkRows(reopened)
    .filter({ hasText: second })
    .getByRole("button", { name: /^La passerelle/u })
    .tap();
  await waitForChapter(reopened, "La passerelle");
  await reopened.waitForFunction(
    (text) => document.activeElement?.textContent === text,
    second,
  );
  await bookmarkRows(reopened).first().waitFor({ state: "hidden" });
  await openBookmarks(reopened);
  await bookmarkRows(reopened)
    .filter({ hasText: first })
    .getByRole("button", { name: /^Supprimer le signet/u })
    .tap();
  await bookmarkRows(reopened)
    .filter({ hasText: first })
    .waitFor({ state: "detached" });
  assert.equal(await bookmarkRows(reopened).count(), 1);
  await reopened
    .getByRole("button", { name: "Retour à la bibliothèque" })
    .tap();
  await reopened.close();

  const afterRemoval = await context.newPage();
  await reopenOffline(afterRemoval);
  await waitForChapter(afterRemoval, "La passerelle");
  await openBookmarks(afterRemoval);
  const currentBookmark = bookmarkRows(afterRemoval).filter({
    hasText: second,
  });
  await currentBookmark
    .locator('.bookmark-open[aria-current="location"]')
    .waitFor();
  assert.equal(await bookmarkRows(afterRemoval).count(), 1);
  await bookmarkPanel(afterRemoval)
    .locator("#reader-bookmark-here")
    .waitFor({ state: "hidden" });
  await currentBookmark
    .getByRole("button", { name: /^Supprimer le signet/u })
    .tap();
  await bookmarkRows(afterRemoval).first().waitFor({ state: "detached" });
  await bookmarkPanel(afterRemoval)
    .getByRole("button", { name: "Ajouter un signet ici", exact: true })
    .waitFor();
});
