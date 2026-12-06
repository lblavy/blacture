import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import type { Page } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { preview } from "vite";
import {
  addBookmarkHere,
  bookmarkRows,
  centerBookmarkParagraph,
  openBookmarks,
} from "./bookmark-actions.ts";
import {
  bookActions,
  bookOpener,
  chooseImport,
  chooseImportAction,
  chooseReplacement,
  importChoice,
  recentBook,
} from "./library-actions.ts";
import {
  expectSectionProgress,
  markSectionRead,
  openOutline,
} from "./reader-actions.ts";

const title = "Atlas des jardins sauvegardé";
const introduction =
  "Avant le premier titre, une Préface raconte l’origine de ce carnet.";
const markdown = new URL("../fixtures/b02/editorial.md", import.meta.url);
const backupMimeType = "application/octet-stream";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGPQja9FQ89O9KAhhlFFAIjAnJFx1hCGAAAAAElFTkSuQmCC";
const pngSignature = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function libraryEntries(page: Page) {
  return page.locator(":is(#catalog, #latest-reading) summary[data-book-key]");
}

async function browserOnLoopback(t: TestContext) {
  const server = await preview({
    build: { outDir: process.env.BLACTURE_TEST_BUILD_DIR ?? "dist" },
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  t.after(() => server.close());
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const browser = await launchChrome();
  t.after(() => browser.close());
  return { origin, browser };
}

async function openLibrary(page: Page, origin: string) {
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.getByRole("button", { name: "Importer", exact: true }).waitFor();
}

async function openBookActions(page: Page) {
  const actions = bookActions(page, title);
  await actions.click();
  return actions.locator("..");
}

async function importAndMarkRead(page: Page) {
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: await readFile(markdown),
  });
  await bookOpener(page, title).click();
  await markSectionRead(page, "Introduction");
  await centerBookmarkParagraph(page, introduction);
  await addBookmarkHere(page, introduction);
  await page.getByRole("button", { name: "Retour à la bibliothèque" }).click();
}

async function selectArchive(page: Page, filename: string, bytes: Buffer) {
  await chooseImport(page, {
    name: filename,
    mimeType: backupMimeType,
    buffer: bytes,
  });
}

async function expectArchiveStatus(page: Page, expected: RegExp | string) {
  const status = page.locator("#import-status");
  try {
    await status.getByText(expected).waitFor();
  } catch (cause) {
    throw new Error(`Import de sauvegarde : ${await status.textContent()}`, {
      cause,
    });
  }
}

async function exportBackup(page: Page, book: string) {
  const menu = bookActions(page, book);
  await menu.click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    menu
      .locator("..")
      .getByRole("button", { name: "Exporter la sauvegarde", exact: true })
      .click(),
  ]);
  return readFile(await download.path());
}

async function importNamedMarkdown(page: Page, book: string, markdown: string) {
  await chooseImport(page, {
    name: `${book}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(markdown),
  });
  await bookOpener(page, book).waitFor();
}

function backToLibrary(page: Page) {
  return page.getByRole("button", { name: "Retour à la bibliothèque" });
}

async function openSection(page: Page, name: string) {
  const outline = await openOutline(page);
  const section = outline.getByRole("button", { name, exact: true });
  await section.click();
  await section.and(outline.locator('[aria-current="location"]')).waitFor();
}

async function respondToRemoval(page: Page, confirm: boolean) {
  const actions = await openBookActions(page);
  const response = page.waitForEvent("dialog").then(async (dialog) => {
    const type = dialog.type();
    const message = dialog.message();
    if (confirm) await dialog.accept();
    else await dialog.dismiss();
    return { type, message };
  });
  const [dialog] = await Promise.all([
    response,
    actions
      .getByRole("button", {
        name: "Supprimer sur tous mes appareils",
        exact: true,
      })
      .click(),
  ]);
  assert.equal(dialog.type, "confirm");
  assert.ok(dialog.message.includes(title));
  assert.match(dialog.message, /tous vos appareils[\s\S]+sa progression/iu);
  assert.match(dialog.message, /Google Drive/iu);
}

async function expectLoadedImage(page: Page, name: string) {
  const image = page.getByRole("img", { name, exact: true });
  await image.waitFor();
  const loaded = await image.evaluate(async (element) => {
    const raster = element as HTMLImageElement;
    await raster.decode();
    return raster.naturalWidth > 0 && raster.naturalHeight > 0;
  });
  assert.equal(loaded, true);
}

test(
  "Chrome imports an offline backup through the shared picker and rejects a damaged archive",
  {
    timeout: 60_000,
  },
  async (t) => {
    const { origin, browser } = await browserOnLoopback(t);

    const source = await browser.newContext({ acceptDownloads: true });
    const page = await source.newPage();
    await openLibrary(page, origin);
    await page.waitForFunction(() =>
      Boolean(navigator.serviceWorker.controller),
    );
    await chooseImport(page, {
      name: "Carnet voisin.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Rivage témoin\n\nUn texte étranger à l’archive."),
    });
    await page
      .locator("#catalog")
      .getByRole("button", { name: "Carnet voisin", exact: true })
      .waitFor();
    await importAndMarkRead(page);

    await source.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    const actions = await openBookActions(page);
    assert.equal(
      await actions
        .getByRole("button", {
          name: "Exporter l’édition précédente",
          exact: true,
          includeHidden: true,
        })
        .count(),
      0,
    );
    const exportBackup = actions.getByRole("button", {
      name: "Exporter la sauvegarde",
      exact: true,
    });
    await exportBackup.waitFor();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      exportBackup.click(),
    ]);
    assert.match(download.suggestedFilename(), /\.blacture$/u);
    assert.ok(download.suggestedFilename().startsWith(title));
    const bytes = await readFile(await download.path());
    assert.ok(bytes.includes(pngSignature));
    await page
      .locator("#book-backup-status")
      .getByText(/Téléchargement.+lancé/iu)
      .waitFor();

    const destination = await browser.newContext();
    const checkingPage = await destination.newPage();
    await openLibrary(checkingPage, origin);
    await checkingPage.waitForFunction(() =>
      Boolean(navigator.serviceWorker.controller),
    );
    await destination.setOffline(true);
    await checkingPage.waitForFunction(() => !navigator.onLine);

    const damagedBytes = Buffer.from(bytes);
    const changedByte = Math.floor(damagedBytes.length / 2);
    damagedBytes[changedByte] = damagedBytes[changedByte]! ^ 1;
    await selectArchive(
      checkingPage,
      "Archive de contrôle.blacture",
      damagedBytes,
    );
    await expectArchiveStatus(
      checkingPage,
      /invalide|endommag|corrompu|altér|impossible|échec/iu,
    );
    assert.equal(await bookActions(checkingPage, title).count(), 0);

    await selectArchive(checkingPage, download.suggestedFilename(), bytes);
    await bookActions(checkingPage, title).waitFor();
    await expectArchiveStatus(checkingPage, /restauré|restauration terminée/iu);
    await selectArchive(checkingPage, download.suggestedFilename(), bytes);
    await expectArchiveStatus(checkingPage, "Cet ouvrage est déjà à jour.");
    assert.equal(await bookActions(checkingPage, title).count(), 1);

    await checkingPage.close();
    const restoredPage = await destination.newPage();
    await openLibrary(restoredPage, origin);
    await bookOpener(restoredPage, title).click();
    await expectSectionProgress(restoredPage, "Introduction", /^Terminé$/u);
    const bookmarks = await openBookmarks(restoredPage);
    await bookmarkRows(restoredPage)
      .filter({ hasText: introduction })
      .waitFor();
    await bookmarks.locator(":scope > summary").click();
    const restoredOutline = await openOutline(restoredPage);
    await restoredOutline
      .getByRole("button", { name: "Atlas des jardins", exact: true })
      .click();
    await expectLoadedImage(restoredPage, "Croquis du jardin");

    await page.reload();
    await bookOpener(page, title).click();
    await expectSectionProgress(page, "Introduction", /^Terminé$/u);
  },
);

test(
  "Chrome merges an archive of the same edition without moving the reading position or duplicating the book",
  { timeout: 60_000 },
  async (t) => {
    const { origin, browser } = await browserOnLoopback(t);
    const source = await browser.newContext({ acceptDownloads: true });
    const destination = await browser.newContext();
    const archivePage = await source.newPage();
    const localPage = await destination.newPage();
    const book = "Carnet partagé des crêtes";
    const ridgeText = "Une balise colorée se dresse sur la crête.";
    const valleyText = "Le ruisseau dessine un méandre dans la vallée.";
    const manuscript = [
      `# Crête\n\n${ridgeText}`,
      "# Refuge\n\nUne porte s’ouvre sur le refuge.",
      `# Vallée\n\n${valleyText}`,
    ].join("\n\n");

    await openLibrary(archivePage, origin);
    await importNamedMarkdown(archivePage, book, manuscript);
    await bookOpener(archivePage, book).click();
    await markSectionRead(archivePage, "Crête");
    await centerBookmarkParagraph(archivePage, ridgeText);
    await addBookmarkHere(archivePage, ridgeText);
    await backToLibrary(archivePage).click();
    const archive = await exportBackup(archivePage, book);

    await openLibrary(localPage, origin);
    await localPage.waitForFunction(() =>
      Boolean(navigator.serviceWorker.controller),
    );
    await destination.setOffline(true);
    await localPage.waitForFunction(() => !navigator.onLine);
    await importNamedMarkdown(localPage, book, manuscript);
    const identity = await bookActions(localPage, book).getAttribute(
      "data-book-key",
    );
    await bookOpener(localPage, book).click();
    await markSectionRead(localPage, "Refuge");
    await openSection(localPage, "Vallée");
    await localPage
      .locator("#fragment-preview")
      .getByText(valleyText, { exact: true })
      .waitFor();
    await backToLibrary(localPage).click();

    await selectArchive(localPage, "Archive du carnet.blacture", archive);
    await expectArchiveStatus(localPage, "Progression et signets récupérés.");
    await selectArchive(localPage, "Archive du carnet.blacture", archive);
    await expectArchiveStatus(localPage, "Cet ouvrage est déjà à jour.");
    assert.equal(await libraryEntries(localPage).count(), 1);
    assert.equal(
      await bookActions(localPage, book).getAttribute("data-book-key"),
      identity,
    );
    assert.equal(await importChoice(localPage).isVisible(), false);

    await localPage.reload();
    await bookOpener(localPage, book).click();
    await localPage
      .locator('#reader-toc [aria-current="location"]')
      .filter({ hasText: "Vallée" })
      .waitFor();
    await expectSectionProgress(localPage, "Refuge", /^Terminé$/u);
    await expectSectionProgress(localPage, "Crête", /^Terminé$/u);
    await openBookmarks(localPage);
    const mark = bookmarkRows(localPage).filter({ hasText: ridgeText });
    await mark.waitFor();
    assert.equal(await mark.count(), 1);
    await mark.getByRole("button", { name: /^Supprimer le signet/u }).click();
    await mark.waitFor({ state: "detached" });
    await backToLibrary(localPage).click();
    await selectArchive(localPage, "Archive du carnet.blacture", archive);
    await expectArchiveStatus(localPage, "Cet ouvrage est déjà à jour.");
    await bookOpener(localPage, book).click();
    const refreshed = await openBookmarks(localPage);
    await refreshed
      .getByRole("button", { name: /^Continuer ma lecture/u })
      .waitFor();
    assert.equal(await mark.count(), 0);
  },
);

test(
  "Chrome asks before importing a backup with a different edition",
  { timeout: 60_000 },
  async (t) => {
    const { origin, browser } = await browserOnLoopback(t);
    const source = await browser.newContext({ acceptDownloads: true });
    const destination = await browser.newContext();
    const archivePage = await source.newPage();
    const localPage = await destination.newPage();
    const book = "Carnet de la pointe";
    const stable = "# Jetée {#jetee}\n\nLe phare veille sur la jetée.";
    const archived = `${stable}\n\n# Île {#ile}\n\nUn bateau fait le tour de l’île.`;
    const local = `${stable}\n\n# Digue {#digue}\n\nLe ressac couvre la digue.`;

    await openLibrary(archivePage, origin);
    await importNamedMarkdown(archivePage, book, archived);
    await bookOpener(archivePage, book).click();
    await markSectionRead(archivePage, "Île");
    await backToLibrary(archivePage).click();
    const archive = await exportBackup(archivePage, book);

    await openLibrary(localPage, origin);
    await importNamedMarkdown(localPage, book, local);
    const originalKey = await bookActions(localPage, book).getAttribute(
      "data-book-key",
    );
    await bookOpener(localPage, book).click();
    await markSectionRead(localPage, "Jetée");
    await backToLibrary(localPage).click();
    await selectArchive(localPage, "Sauvegarde de la pointe.blacture", archive);
    await chooseImportAction(localPage, "Annuler");
    assert.equal(await libraryEntries(localPage).count(), 1);
    assert.equal(
      await bookActions(localPage, book).getAttribute("data-book-key"),
      originalKey,
    );

    await selectArchive(localPage, "Sauvegarde de la pointe.blacture", archive);
    await chooseImportAction(localPage, "Créer une copie");
    const copy = `${book} (copie)`;
    await bookOpener(localPage, copy).click();
    await expectSectionProgress(localPage, "Île", /^Terminé$/u);
    await expectSectionProgress(localPage, "Jetée", /^Non commencé(?:\.|$)/u);
    await backToLibrary(localPage).click();
    assert.equal(await libraryEntries(localPage).count(), 2);

    const copyMenu = bookActions(localPage, copy);
    await copyMenu.click();
    await Promise.all([
      localPage.waitForEvent("dialog").then((confirm) => confirm.accept()),
      copyMenu
        .locator("..")
        .getByRole("button", {
          name: "Supprimer sur tous mes appareils",
          exact: true,
        })
        .click(),
    ]);
    await bookOpener(localPage, copy).waitFor({ state: "detached" });
    await selectArchive(localPage, "Sauvegarde de la pointe.blacture", archive);
    await chooseImportAction(localPage, "Remplacer l’édition");
    await localPage
      .locator("#import-status")
      .getByText(/Ouvrage remplacé/iu)
      .waitFor();
    await bookOpener(localPage, book).click();
    await expectSectionProgress(localPage, "Jetée", /^Terminé$/u);
    await expectSectionProgress(localPage, "Île", /^Terminé$/u);
    await openSection(localPage, "Île");
    await localPage
      .locator("#fragment-preview")
      .getByText("Un bateau fait le tour de l’île.", { exact: true })
      .waitFor();
  },
);

test(
  "Chrome replaces a book once, keeps reliable progress and lets the reader recover the previous edition",
  { timeout: 60_000 },
  async (t) => {
    const { origin, browser } = await browserOnLoopback(t);
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    await openLibrary(page, origin);
    await page.waitForFunction(() =>
      Boolean(navigator.serviceWorker.controller),
    );
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);

    const stableExcerpt = "La haie fruitière longe la prairie.";
    const stable = `# Découverte du jardin {#decouverte}\n\n${stableExcerpt}`;
    const oldPassage = "L’ancienne passerelle traverse la mare.";
    const newPassage = "Un nouveau sentier contourne la mare.";
    const previousEdition = [
      stable,
      "# Passerelle {#passerelle}",
      oldPassage,
      `![Dessin de la passerelle](data:image/png;base64,${png})`,
    ].join("\n\n");
    const nextEdition = `${stable}\n\n# Nouveau sentier {#sentier}\n\n${newPassage}`;
    const actionsTrigger = bookActions(page, title);
    const importStatus = page.locator("#import-status");
    const backToLibrary = page.getByRole("button", {
      name: "Retour à la bibliothèque",
    });
    async function selectMarkdown(contents: string) {
      await chooseImport(page, {
        name: `${title}.md`,
        mimeType: "text/markdown",
        buffer: Buffer.from(contents),
      });
    }

    await selectMarkdown(previousEdition);
    const previousKey = await actionsTrigger.getAttribute("data-book-key");
    assert.ok(previousKey);
    await bookOpener(page, title).click();
    await page
      .locator("#fragment-preview")
      .getByText(stableExcerpt, { exact: true })
      .waitFor();
    await addBookmarkHere(page, stableExcerpt);
    await (await openBookmarks(page)).locator(":scope > summary").click();
    await markSectionRead(page, "Découverte du jardin");
    const outline = await openOutline(page);
    const oldSection = outline.getByRole("button", {
      name: "Passerelle",
      exact: true,
    });
    await oldSection.click();
    await expectLoadedImage(page, "Dessin de la passerelle");
    await centerBookmarkParagraph(page, oldPassage);
    await addBookmarkHere(page, oldPassage);
    await backToLibrary.click();

    await chooseReplacement(page, title, Buffer.from(nextEdition), false);
    assert.equal(
      await actionsTrigger.getAttribute("data-book-key"),
      previousKey,
    );
    assert.equal(await libraryEntries(page).count(), 1);
    await chooseReplacement(page, title, Buffer.from(nextEdition), true);
    await importStatus.getByText(/Ouvrage remplacé/iu).waitFor();
    await page.waitForFunction((oldKey) => {
      const entries = document.querySelectorAll<HTMLElement>(
        ":is(#catalog, #latest-reading) summary[data-book-key]",
      );
      return entries.length === 1 && entries[0]?.dataset.bookKey !== oldKey;
    }, previousKey);
    assert.equal(await actionsTrigger.count(), 1);
    await selectMarkdown(nextEdition);
    await importStatus
      .getByText("Cet ouvrage est déjà dans la bibliothèque.", { exact: true })
      .waitFor({ state: "attached" });
    assert.equal(await libraryEntries(page).count(), 1);
    await page.locator("#reader").waitFor();
    await expectSectionProgress(page, "Découverte du jardin", /^Terminé$/u);
    const bookmarks = await openBookmarks(page);
    await bookmarkRows(page)
      .filter({ hasText: stableExcerpt })
      .getByRole("button", { name: /^Découverte du jardin/u })
      .waitFor();
    const missingBookmark = bookmarkRows(page).filter({ hasText: oldPassage });
    await missingBookmark
      .getByText("Emplacement introuvable", { exact: true })
      .waitFor();
    await missingBookmark
      .getByRole("button", { name: /^Supprimer le signet/u })
      .waitFor();
    await bookmarks.locator(":scope > summary").click();
    await (
      await openOutline(page)
    )
      .getByRole("button", {
        name: "Nouveau sentier",
        exact: true,
      })
      .click();
    await page
      .locator("#fragment-preview")
      .getByText(newPassage, { exact: true })
      .waitFor();
    await expectSectionProgress(
      page,
      "Nouveau sentier",
      /^Non commencé(?:\.|$)/u,
    );
    await backToLibrary.click();

    const actions = await openBookActions(page);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      actions
        .getByRole("button", { name: "Exporter l’édition précédente" })
        .click(),
    ]);
    assert.match(download.suggestedFilename(), /\.blacture$/u);
    const archive = await readFile(await download.path());
    assert.ok(archive.includes(pngSignature));
    await respondToRemoval(page, false);
    assert.equal(await libraryEntries(page).count(), 1);
    const previousStillAvailable = (await openBookActions(page)).getByRole(
      "button",
      { name: "Exporter l’édition précédente", exact: true },
    );
    await previousStillAvailable.waitFor();
    await previousStillAvailable.press("Escape");
    await respondToRemoval(page, true);
    await page
      .locator("#book-backup-status")
      .getByText(/supprimé de la bibliothèque/iu)
      .waitFor();
    await actionsTrigger.waitFor({ state: "detached" });

    await selectArchive(page, download.suggestedFilename(), archive);
    assert.equal(
      await actionsTrigger.getAttribute("data-book-key"),
      previousKey,
    );
    await recentBook(page, title)
      .getByRole("button", { name: title, exact: true })
      .click();
    await expectSectionProgress(page, "Découverte du jardin", /^Terminé$/u);
    await oldSection
      .and(outline.locator('[aria-current="location"]'))
      .waitFor();
    await page
      .locator("#fragment-preview")
      .getByText(oldPassage, { exact: true })
      .waitFor();
    await expectLoadedImage(page, "Dessin de la passerelle");
  },
);
