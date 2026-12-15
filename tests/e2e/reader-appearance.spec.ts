import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";
import { openOutline, sectionCheck } from "./reader-actions.ts";

const bookTitle = "Carnet synthétique de la source";
const section = "Sentier de la source";
const passage = "Le panneau de la source indique la montagne 山 et l’eau 水.";
const editorialBook = "Carnet synthétique des belvédères";
const wideViewport = { width: 1400, height: 800 };
const compactViewport = { width: 390, height: 844 };
const prose =
  "Le long de la rive, les visiteurs empruntent un sentier sinueux qui " +
  "contourne le mur de briques et monte vers les premiers arbres du vallon.";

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
  origin = `http://127.0.0.1:${address.port}`;
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

function appearance(page: Page) {
  return {
    toggle: page.locator("#reader-settings > summary"),
    size: page.getByLabel("Taille du texte", { exact: true }),
    family: page.getByLabel("Police", { exact: true }),
    width: page.getByLabel("Largeur du texte", { exact: true }),
    spacing: page.getByLabel("Interligne", { exact: true }),
  };
}

function reading(page: Page) {
  return page.getByRole("article", { name: "Contenu de l’ouvrage" });
}

function layout(article: Locator) {
  return article.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      family: style.fontFamily,
      size: Number.parseFloat(style.fontSize),
      lineHeight: Number.parseFloat(style.lineHeight),
      width: element.clientWidth,
    };
  });
}

async function anchorTop(target: Locator, align = false) {
  return target.evaluate((element, reposition) => {
    const toolbar = document.querySelector("#reader-toolbar");
    const header = document.querySelector("#site-header");
    const viewportTop = () =>
      Math.max(
        toolbar?.getBoundingClientRect().bottom ?? 0,
        header?.getBoundingClientRect().bottom ?? 0,
      );
    function align() {
      window.scrollBy({
        top: element.getBoundingClientRect().top - viewportTop() - 4,
        behavior: "instant",
      });
    }
    if (reposition) {
      align();
      // The header can reach its sticky edge during the first scroll.
      align();
    }
    return element.getBoundingClientRect().top - viewportTop();
  }, align);
}

async function assertAnchor(target: Locator, y: number, setting: string) {
  const actual = await anchorTop(target);
  assert.ok(
    Math.abs(actual - y) <= 8,
    `${setting} moved the passage from ${y}px to ${actual}px below the toolbar`,
  );
}

async function importFixture(page: Page) {
  const paragraphs = Array.from({ length: 32 }, (_, index) =>
    `Habitant ${index + 1}. ${prose}`.repeat(3),
  );
  await chooseImport(page, {
    name: `${bookTitle}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(
      [
        `# ${section}`,
        ...paragraphs.slice(0, 17),
        passage,
        ...paragraphs.slice(17),
      ].join("\n\n"),
    ),
  });
  const book = bookOpener(page, bookTitle);
  await book.waitFor();
  await book.click();
}

test("Chrome keeps the reading passage stable while appearance changes and restores preferences offline", async (t) => {
  const context = await browser.newContext({
    viewport: wideViewport,
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(7_500);
  await page.clock.install({ time: new Date("2026-01-01T08:00:00Z") });
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await importFixture(page);
  const article = reading(page);
  const target = article.getByText(passage, { exact: true });
  await target.waitFor();
  const route = page.url();

  await openOutline(page);
  const check = sectionCheck(page, section);
  await check.waitFor();
  assert.equal(await check.getAttribute("aria-checked"), "false");
  const controls = appearance(page);
  await controls.toggle.click();
  await controls.family.waitFor();
  assert.equal(await controls.size.inputValue(), "20");
  assert.equal(await controls.family.inputValue(), "serif");
  assert.equal(await controls.width.inputValue(), "standard");
  assert.equal(await controls.spacing.inputValue(), "standard");

  const y = await anchorTop(target, true);
  assert.ok(Math.abs(y - 4) <= 1, `Could not place the passage: ${y}`);
  const original = await layout(article);
  await controls.family.selectOption({ label: "Sans empattements" });
  const sans = await layout(article);
  assert.notEqual(sans.family, original.family);
  assert.equal(sans.size, original.size);
  await assertAnchor(target, y, "Sans empattements");

  await controls.width.selectOption({ label: "Étroite" });
  const narrow = await layout(article);
  assert.ok(narrow.width < sans.width);
  assert.equal(narrow.family, sans.family);
  assert.equal(narrow.size, sans.size);
  await assertAnchor(target, y, "Étroite");

  await controls.width.selectOption({ label: "Large" });
  const wide = await layout(article);
  assert.ok(wide.width > sans.width);
  await assertAnchor(target, y, "Large");

  await controls.spacing.selectOption({ label: "Aéré" });
  const airy = await layout(article);
  assert.ok(airy.lineHeight > wide.lineHeight);
  assert.equal(airy.size, wide.size);
  assert.equal(airy.width, wide.width);
  await assertAnchor(target, y, "Aéré");

  assert.deepEqual(await controls.spacing.locator("option").allTextContents(), [
    "Resserré",
    "Standard",
    "Aéré",
  ]);
  await controls.spacing.selectOption({ label: "Resserré" });
  const custom = await layout(article);
  assert.ok(custom.lineHeight < wide.lineHeight);
  assert.equal(custom.size, wide.size);
  assert.equal(custom.width, wide.width);
  await assertAnchor(target, y, "Resserré");
  await page.clock.runFor(12_000);
  assert.equal(await check.getAttribute("aria-checked"), "false");

  // A wide window can still lose available reading width to the outline.
  await page.setViewportSize({ width: 990, height: wideViewport.height });
  await controls.width.waitFor();
  const divider = page.getByRole("separator", { name: "Largeur du sommaire" });
  await divider.press("End");
  await controls.width.waitFor({ state: "hidden" });
  await divider.press("Home");
  if (!(await controls.spacing.isVisible())) await controls.toggle.click();
  await controls.width.waitFor();
  assert.equal(await controls.width.inputValue(), "wide");

  await page.setViewportSize(compactViewport);
  await controls.spacing.waitFor();
  await controls.width.waitFor({ state: "hidden" });
  assert.equal(await controls.family.inputValue(), "sans-serif");
  assert.equal(await controls.spacing.inputValue(), "tight");
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth + 1,
    ),
  );

  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  reopened.setDefaultTimeout(7_500);
  await reopened.setViewportSize(compactViewport);
  await reopened.goto(route);
  await reopened.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  await reading(reopened).getByText(passage, { exact: true }).waitFor();
  const restored = appearance(reopened);
  await restored.toggle.tap();
  await restored.family
    .locator("option:checked")
    .filter({ hasText: "Sans empattements" })
    .waitFor({ state: "attached" });
  await restored.spacing
    .locator("option:checked")
    .filter({ hasText: "Resserré" })
    .waitFor({ state: "attached" });
  assert.equal(await restored.spacing.inputValue(), "tight");
  assert.equal(await restored.size.inputValue(), "20");
  assert.equal(await restored.width.isVisible(), false);
  const effective = await layout(reading(reopened));
  assert.equal(effective.family, custom.family);
  assert.equal(effective.lineHeight, custom.lineHeight);
  await reopened.setViewportSize(wideViewport);
  await restored.width.waitFor();
  assert.equal(await restored.width.inputValue(), "wide");

  await reopened.setViewportSize(compactViewport);
  await reopened.locator("#reading-library-tab").tap();
  await chooseImport(reopened, {
    name: `${editorialBook}.md`,
    mimeType: "text/markdown",
    buffer: await readFile(
      new URL("../fixtures/b03/belvederes.md", import.meta.url),
    ),
  });
  await bookOpener(reopened, editorialBook).tap();
  const sectionEntry = (await openOutline(reopened)).getByRole("button", {
    name: "Jardin de l’est",
    exact: true,
  });
  await sectionEntry.tap();
  const otherArticle = reading(reopened);
  const image = otherArticle.getByRole("img", {
    name: "Croquis du jardin de l’est",
  });
  await image.waitFor();
  assert.ok(
    (await image.evaluate(async (element: HTMLImageElement) => {
      await element.decode();
      return element.naturalWidth;
    })) > 0,
  );
  const otherAppearance = await layout(otherArticle);
  assert.equal(otherAppearance.family, original.family);
  assert.equal(otherAppearance.lineHeight, original.lineHeight);
  await otherArticle
    .getByRole("link", { name: "Note du balcon", exact: true })
    .tap();
  await otherArticle
    .getByText(/Le balcon était autrefois un observatoire pour les pluies/u)
    .waitFor();
});
