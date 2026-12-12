import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { preview } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import {
  catalogueBook,
  chooseBookAction,
  chooseImport,
} from "./library-actions.ts";

const book = "Balade imaginaire";
const rootFolder = "Promenades";
const childFolder = "Carnets d’hiver";
const renamedFolder = "Carnets du verger";

function openFolder(page: Page, name: string) {
  return page.getByRole("button", {
    name: `Ouvrir le dossier ${name}`,
    exact: true,
  });
}

async function createFolder(page: Page, name: string) {
  await page.getByRole("button", { name: "Nouveau dossier" }).click();
  await page.getByLabel("Nom du dossier").fill(name);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await openFolder(page, name).waitFor();
}

async function folderAction(page: Page, name: string, label: string) {
  const menu = page.getByLabel(`Actions du dossier ${name}`, { exact: true });
  await menu.click();
  await menu
    .locator("..")
    .getByRole("button", { name: label, exact: true })
    .click();
}

async function moveBook(page: Page) {
  await chooseBookAction(page, book, "Déplacer dans un dossier");
  await page
    .getByLabel("Dossier de destination")
    .selectOption({ label: `${rootFolder} / ${childFolder}` });
  await page.getByRole("button", { name: "Déplacer", exact: true }).click();
  await catalogueBook(page, book).waitFor({ state: "hidden" });
}

async function renameAndMoveFolder(page: Page) {
  await folderAction(page, childFolder, "Renommer le dossier");
  await page.getByLabel("Nom du dossier").fill(renamedFolder);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await openFolder(page, renamedFolder).waitFor();
  await folderAction(page, renamedFolder, "Déplacer le dossier");
  await page.getByLabel("Dossier de destination").selectOption("");
  await page.getByRole("button", { name: "Déplacer", exact: true }).click();
  await openFolder(page, renamedFolder).waitFor({ state: "hidden" });
}

for (const width of [320, 1120]) {
  test(`Chrome organise la bibliothèque hors ligne à ${width} px`, async (t) => {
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
    const context = await browser.newContext({
      viewport: { width, height: 760 },
      isMobile: width === 320,
      hasTouch: width === 320,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(origin);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await chooseImport(page, {
      name: `${book}.md`,
      mimeType: "text/markdown",
      buffer: Buffer.from("# Balade imaginaire\n\nLa promenade continue."),
    });
    await catalogueBook(page, book).waitFor();
    await context.setOffline(true);
    await createFolder(page, rootFolder);
    await openFolder(page, rootFolder).click();
    await createFolder(page, childFolder);
    const trail = page.getByRole("navigation", {
      name: "Dossier de la bibliothèque",
    });
    await trail
      .getByRole("button", { name: "Bibliothèque", exact: true })
      .click();
    await moveBook(page);

    await openFolder(page, rootFolder).click();
    await openFolder(page, childFolder).click();
    await catalogueBook(page, book).waitFor();
    assert.equal(
      await trail
        .locator('[aria-current="location"]')
        .getByText(childFolder, { exact: true })
        .textContent(),
      childFolder,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await trail.getByRole("button", { name: rootFolder, exact: true }).click();
    await renameAndMoveFolder(page);
    await trail
      .getByRole("button", { name: "Bibliothèque", exact: true })
      .click();
    await openFolder(page, renamedFolder).waitFor();
    await folderAction(page, renamedFolder, "Supprimer le dossier");
    const confirmation = page.getByRole("dialog", {
      name: `Supprimer « ${renamedFolder} » ?`,
    });
    await confirmation
      .getByText("Un ouvrage est rangé", { exact: false })
      .waitFor();
    await confirmation
      .getByRole("button", { name: "Annuler", exact: true })
      .click();
    await openFolder(page, renamedFolder).waitFor();
    await folderAction(page, renamedFolder, "Supprimer le dossier");
    await confirmation
      .getByRole("button", { name: "Transférer à la racine" })
      .click();
    await catalogueBook(page, book).waitFor();
    await openFolder(page, renamedFolder).waitFor({ state: "hidden" });
    await page.reload();
    await catalogueBook(page, book).waitFor();
    await openFolder(page, renamedFolder).waitFor({ state: "hidden" });
  });
}
