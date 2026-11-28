import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { chromium, type Page } from "playwright-core";
import { preview } from "vite";
import {
  bookActions,
  bookOpener,
  chooseImport,
  chooseReplacement,
  closeSettings,
  openSettings,
  recentBook,
} from "./library-actions.ts";
import {
  expectSectionProgress,
  markSectionRead,
  openOutline,
} from "./reader-actions.ts";

const title = "Atlas des jardins sauvegardé";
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
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  return { origin, browser };
}

async function openLibrary(page: Page, origin: string) {
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.getByRole("button", { name: "Importer", exact: true }).waitFor();
}

async function openBackupPanel(page: Page) {
  const settings = await openSettings(page);
  await settings.getByText("Restaurer une sauvegarde", { exact: true }).click();
  assert.equal(await settings.getByLabel("Ouvrage à sauvegarder").count(), 0);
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
  await page.getByRole("button", { name: "Retour à la bibliothèque" }).click();
}

async function selectArchive(page: Page, filename: string, bytes: Buffer) {
  await page.getByLabel("Fichier de sauvegarde").setInputFiles({
    name: filename,
    mimeType: backupMimeType,
    buffer: bytes,
  });
}

function restoreButton(page: Page) {
  return page.getByRole("button", { name: "Restaurer l’ouvrage", exact: true });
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
      .getByRole("button", { name: "Retirer de cet appareil", exact: true })
      .click(),
  ]);
  assert.equal(dialog.type, "confirm");
  assert.ok(dialog.message.includes(title));
  assert.match(dialog.message, /progression locale/iu);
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
  "Chrome restores an offline backup to a clean profile and rejects damaged and duplicate archives",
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
    await openBackupPanel(checkingPage);
    const status = checkingPage.locator("#backup-status");
    await selectArchive(checkingPage, download.suggestedFilename(), bytes);
    await checkingPage
      .getByRole("button", { name: "Vérifier la sauvegarde" })
      .click();
    await status
      .getByText(/Intégrité vérifiée .+Données de progression présentes/iu)
      .waitFor();
    assert.equal(await bookActions(checkingPage, title).count(), 0);

    const damagedBytes = Buffer.from(bytes);
    const changedByte = Math.floor(damagedBytes.length / 2);
    damagedBytes[changedByte] = damagedBytes[changedByte]! ^ 1;
    await selectArchive(
      checkingPage,
      "Archive de contrôle.blacture",
      damagedBytes,
    );
    await restoreButton(checkingPage).click();
    await status
      .getByText(/invalide|endommag|corrompu|altér|impossible|échec/iu)
      .waitFor();
    assert.equal(await bookActions(checkingPage, title).count(), 0);

    await selectArchive(checkingPage, download.suggestedFilename(), bytes);
    await restoreButton(checkingPage).click();
    await bookActions(checkingPage, title).waitFor();
    await status.getByText(/restauré|restauration terminée/iu).waitFor();
    await selectArchive(checkingPage, download.suggestedFilename(), bytes);
    await restoreButton(checkingPage).click();
    await status
      .getByText(/déjà (présent|dans|existant)|figure déjà/iu)
      .waitFor();
    assert.equal(await bookActions(checkingPage, title).count(), 1);

    await checkingPage.close();
    const restoredPage = await destination.newPage();
    await openLibrary(restoredPage, origin);
    await bookOpener(restoredPage, title).click();
    await expectSectionProgress(restoredPage, "Introduction", /^Terminé$/u);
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

    const stable =
      "# Découverte du jardin {#decouverte}\n\nLa haie fruitière longe la prairie.";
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
    await markSectionRead(page, "Découverte du jardin");
    const outline = await openOutline(page);
    const oldSection = outline.getByRole("button", {
      name: "Passerelle",
      exact: true,
    });
    await oldSection.click();
    await expectLoadedImage(page, "Dessin de la passerelle");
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
    await importStatus.getByText("Import terminé.", { exact: true }).waitFor();
    assert.equal(await libraryEntries(page).count(), 1);
    await bookOpener(page, title).click();
    await expectSectionProgress(page, "Découverte du jardin", /^Terminé$/u);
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
    await expectSectionProgress(page, "Nouveau sentier", /^Non commencé$/u);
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
      .getByText(/retiré de cet appareil/iu)
      .waitFor();
    await actionsTrigger.waitFor({ state: "detached" });

    await openBackupPanel(page);
    await selectArchive(page, download.suggestedFilename(), archive);
    await restoreButton(page).click();
    assert.equal(
      await actionsTrigger.getAttribute("data-book-key"),
      previousKey,
    );
    await closeSettings(page);
    await recentBook(page, title)
      .getByRole("button", {
        name: "Reprendre la dernière consultation",
        exact: true,
      })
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
