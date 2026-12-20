import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import type { Browser, Page } from "playwright-core";
import { preview } from "vite";
import {
  addBookmarkHere,
  bookmarkRows,
  centerBookmarkParagraph,
  openBookmarks,
} from "./bookmark-actions.ts";
import { launchChrome } from "./chrome-launch.ts";
import {
  catalogueBook,
  chooseBookAction,
  chooseImport,
  closeSettings,
  openSettings,
  recentBook,
} from "./library-actions.ts";
import {
  expectSectionProgress,
  markSectionRead,
  openOutline,
} from "./reader-actions.ts";

const title = "Carnet du canal";
const companion = "Terrasses du nord";
const folder = "Promenades";
const subfolder = "Bords de l’eau";
const excerpt = "Une passerelle borde le canal et les roseaux.";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGPQja9FQ89O9KAhhlFFAIjAnJFx1hCGAAAAAElFTkSuQmCC";
const markdown = `# Jardin\n\n${excerpt}\n\n![Croquis du canal](data:image/png;base64,${png})\n\n# Rivage\n\nUne lumière remonte le fleuve.`;

async function serveLibrary(t: TestContext) {
  const server = await preview({
    build: { outDir: process.env.BLACTURE_TEST_BUILD_DIR ?? "dist" },
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  t.after(() => server.close());
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== "string");
  const browser = await launchChrome();
  t.after(() => browser.close());
  return { origin: `http://127.0.0.1:${address.port}`, browser };
}

async function openOfflineLibrary(
  browser: Browser,
  origin: string,
  width: number,
) {
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width, height: 760 },
    isMobile: width === 360,
    hasTouch: width === 360,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  return page;
}

async function importBook(page: Page, name: string, content: string) {
  await chooseImport(page, {
    name: `${name}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(content),
  });
  await catalogueBook(page, name).waitFor();
}

function folderButton(page: Page, name: string) {
  return page.getByRole("button", {
    name: `Ouvrir le dossier ${name}`,
    exact: true,
  });
}

async function createFolder(page: Page, name: string) {
  await page.getByRole("button", { name: "Nouveau dossier" }).click();
  await page.getByLabel("Nom du dossier").fill(name);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await folderButton(page, name).waitFor();
}

function backToLibrary(page: Page) {
  return page.locator("#reading-library-tab");
}

async function goToRoot(page: Page) {
  const trail = page.getByRole("navigation", {
    name: "Dossier de la bibliothèque",
  });
  await trail
    .getByRole("button", { name: "Bibliothèque", exact: true })
    .click();
}

async function prepareSource(page: Page) {
  await importBook(page, title, markdown);
  await importBook(page, companion, "# Collines\n\nLe jour se lève.");
  await createFolder(page, folder);
  await folderButton(page, folder).click();
  await createFolder(page, subfolder);
  await goToRoot(page);
  await chooseBookAction(page, title, "Déplacer dans un dossier");
  await page
    .getByLabel("Dossier de destination")
    .selectOption({ label: `${folder} / ${subfolder}` });
  await page.getByRole("button", { name: "Déplacer", exact: true }).click();
  await catalogueBook(page, title).waitFor({ state: "hidden" });
  await openFolderBook(page);
  // Opening the book moves focus into the passage and closes compact menus.
  await page.locator("#fragment-preview").getByText(excerpt).waitFor();
  await markSectionRead(page, "Jardin");
  await centerBookmarkParagraph(page, excerpt);
  await addBookmarkHere(page, excerpt);
  await openBookmarks(page).then((panel) =>
    panel.locator(":scope > summary").click(),
  );
  await backToLibrary(page).click();
  await goToRoot(page);
}

async function openFolderBook(page: Page) {
  await folderButton(page, folder).click();
  await folderButton(page, subfolder).click();
  await catalogueBook(page, title).click();
}

async function downloadArchive(page: Page) {
  const settings = await openSettings(page);
  const section = settings.getByText("Sauvegarde", { exact: true });
  const button = settings.getByRole("button", {
    name: "Exporter la bibliothèque",
    exact: true,
  });
  if (!(await button.isVisible())) await section.click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button.click(),
  ]);
  assert.match(download.suggestedFilename(), /\.blacture$/iu);
  const contents = await readFile(await download.path());
  await closeSettings(page);
  return {
    name: download.suggestedFilename(),
    mimeType: "application/octet-stream",
    buffer: contents,
  };
}

async function assertRestoredReader(page: Page) {
  await expectSectionProgress(page, "Jardin", /^Terminé$/u);
  const panel = await openBookmarks(page);
  const bookmark = bookmarkRows(page).filter({ hasText: excerpt });
  await bookmark.waitFor();
  assert.equal(await bookmark.count(), 1);
  await panel.locator(":scope > summary").click();
  const image = page.getByRole("img", {
    name: "Croquis du canal",
    exact: true,
  });
  assert.ok(
    await image.evaluate(async (node) => {
      const element = node as HTMLImageElement;
      await element.decode();
      return element.naturalWidth > 0;
    }),
  );
}

async function chooseArchive(
  page: Page,
  archive: Awaited<ReturnType<typeof downloadArchive>>,
) {
  await chooseImport(page, archive);
  const status = page.locator("#import-status");
  await status.getByText(/Bibliothèque restaurée/iu).waitFor();
  assert.match(await status.innerText(), /2 ouvrage/iu);
}

for (const width of [360, 1120]) {
  test(
    `Chrome restaure une bibliothèque complète hors ligne à ${width} px`,
    { timeout: 90_000 },
    async (t) => {
      const { browser, origin } = await serveLibrary(t);
      const source = await openOfflineLibrary(browser, origin, width);
      await prepareSource(source);
      const archive = await downloadArchive(source);
      const target = await openOfflineLibrary(browser, origin, width);

      const damaged = Buffer.from(archive.buffer);
      const last = damaged.length - 1;
      damaged[last] = damaged[last]! ^ 1;
      await chooseImport(target, { ...archive, buffer: damaged });
      await target
        .locator("#import-status")
        .getByText(
          /invalide|incomplète|endommagée|ne correspond|impossible|échec/iu,
        )
        .waitFor();
      assert.equal(await catalogueBook(target, companion).count(), 0);
      assert.equal(await folderButton(target, folder).count(), 0);
      assert.equal(await recentBook(target, title).count(), 0);

      await chooseArchive(target, archive);
      await recentBook(target, title).waitFor();
      await catalogueBook(target, companion).waitFor();
      await openFolderBook(target);
      await assertRestoredReader(target);
      await markSectionRead(target, "Rivage");
      await backToLibrary(target).click();
      await goToRoot(target);
      await catalogueBook(target, companion).click();
      await target
        .getByRole("heading", { name: "Collines", exact: true })
        .waitFor();
      await backToLibrary(target).click();
      await recentBook(target, companion).waitFor();
      await chooseArchive(target, archive);
      assert.equal(await folderButton(target, folder).count(), 1);
      await recentBook(target, companion).waitFor();
      assert.equal(await catalogueBook(target, companion).count(), 0);

      await target.reload();
      await openFolderBook(target);
      await expectSectionProgress(target, "Rivage", /^Terminé$/u);
      await assertRestoredReader(target);
      const outline = await openOutline(target);
      assert.equal(
        await outline
          .getByRole("checkbox", { name: "Lecture de Jardin", exact: true })
          .count(),
        1,
      );
    },
  );
}
