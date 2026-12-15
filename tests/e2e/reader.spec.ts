import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { preview, type PreviewServer } from "vite";
import { bookOpener, chooseImport } from "./library-actions.ts";

const atlas = "Atlas synthétique des belvédères";
const east = "Jardin de l’est";
const west = "Jardin de l’ouest";
const terraceText =
  "Depuis la terrasse haute, on distingue les montagnes 山 et la rivière 水.";
const fixturePath = new URL("../fixtures/b03/belvederes.md", import.meta.url);

let server: PreviewServer;
let browser: Browser;
let origin: string;
let atlasSource: Buffer;

before(async () => {
  atlasSource = await readFile(fixturePath);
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

function book(page: Page, name: string) {
  return page.locator("#catalog").getByRole("button", { name, exact: true });
}

function reading(page: Page) {
  return page.getByRole("article", { name: "Contenu de l’ouvrage" });
}

async function loadShell(page: Page, url = origin) {
  page.setDefaultTimeout(10_000);
  await page.goto(url);
}

async function importBook(page: Page, title: string, source: Buffer) {
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: source,
  });
  try {
    await book(page, title).waitFor();
  } catch (error) {
    const status = await page.locator("#import-status").textContent();
    const diagnostics = await page.locator("#import-diagnostics").textContent();
    throw new Error(`Import state: ${status ?? ""} ${diagnostics ?? ""}`, {
      cause: error,
    });
  }
}

async function openOutline(page: Page) {
  const toc = page.locator("#reader-toc-panel");
  if ((await toc.getAttribute("open")) === null) {
    await toc.locator(":scope > summary").click();
  }
  return toc;
}

async function checkImageLoaded(page: Page, altText: string) {
  const image = reading(page).getByRole("img", { name: altText });
  await image.waitFor();
  const width = await image.evaluate(async (element) => {
    const raster = element as HTMLImageElement;
    await raster.decode();
    return raster.naturalWidth;
  });
  assert.ok(width > 0);
}

async function expectOutlineFillsHeight(page: Page) {
  try {
    await page.waitForFunction(() => {
      const toc = document.querySelector("#reader-toc");
      const toolbar = document.querySelector("#reader-toolbar");
      const header = document.querySelector("#site-header");
      if (!toc || !toolbar || !header) return false;
      const bounds = toc.getBoundingClientRect();
      const top = Math.max(
        header.getBoundingClientRect().bottom,
        toolbar.getBoundingClientRect().bottom,
      );
      return (
        bounds.top >= top - 1 &&
        Math.abs(innerHeight - bounds.bottom) < 2 &&
        bounds.height > 0
      );
    });
  } catch (cause) {
    const bounds = await page.evaluate(() => {
      const rect = (id: string) =>
        document.getElementById(id)?.getBoundingClientRect();
      return {
        top: rect("reader-toc")?.top,
        bottom: rect("reader-toc")?.bottom,
        toolbarBottom: rect("reader-toolbar")?.bottom,
        headerBottom: rect("site-header")?.bottom,
        viewport: innerHeight,
      };
    });
    throw new Error(`Outline bounds: ${JSON.stringify(bounds)}`, { cause });
  }
}

test("Chrome fills and resizes the outline and keeps the preference after reloading", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1120, height: 730 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await loadShell(page);
  await importBook(page, atlas, atlasSource);
  await book(page, atlas).click();

  const outline = await openOutline(page);
  const section = outline.getByRole("button", { name: east, exact: true });
  await section.waitFor();
  await expectOutlineFillsHeight(page);
  const branch = outline.getByLabel(`Sous-sections de ${east}`, {
    exact: true,
  });
  const rowBounds = (await section.boundingBox())!;
  const branchBounds = (await branch.boundingBox())!;
  assert.ok(
    rowBounds.height <= 26 && Math.abs(rowBounds.y - branchBounds.y) < 2,
  );
  const branchCheck = outline.getByRole("checkbox", {
    name: `Lecture de ${east}`,
    exact: true,
  });
  const leafCheck = outline.getByRole("checkbox", {
    name: "Lecture de Notes",
    exact: true,
  });
  const branchMark = (await branchCheck.boundingBox())!;
  const leafMark = (await leafCheck.boundingBox())!;
  assert.ok(branchBounds.x + branchBounds.width <= branchMark.x + 1);
  assert.ok(Math.abs(branchMark.x - leafMark.x) < 2);
  const position = page.url();
  const checked = await branchCheck.getAttribute("aria-checked");
  await branch.click();
  assert.equal(await branch.getAttribute("aria-expanded"), "true");
  assert.equal(await branchCheck.getAttribute("aria-checked"), checked);
  assert.equal(page.url(), position);
  await branch.click();

  const divider = page.getByRole("separator", { name: "Largeur du sommaire" });
  const initial = (await outline.boundingBox())!.width;
  const { x, y, width, height } = (await divider.boundingBox())!;
  assert.ok(width >= 7 && width <= 9);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 90, y + height / 2, { steps: 4 });
  await page.mouse.up();
  const expanded = (await outline.boundingBox())!.width;
  assert.ok(expanded >= initial + 70);
  await divider.press("ArrowLeft");
  const preferred = (await outline.boundingBox())!.width;
  assert.ok(preferred < expanded);
  await page.reload();
  await section.waitFor();
  assert.ok(Math.abs((await outline.boundingBox())!.width - preferred) < 2);

  await page.setViewportSize({ width: 320, height: 640 });
  await divider.waitFor({ state: "hidden" });
  await page.locator("#reader-toolbar > #reader-toc-panel").waitFor();
  await openOutline(page);
  await expectOutlineFillsHeight(page);
  await page.setViewportSize({ width: 1120, height: 730 });
  await page.locator("#reader-layout > #reader-toc-panel").waitFor();
  await divider.waitFor();
  assert.ok(Math.abs((await outline.boundingBox())!.width - preferred) < 2);
});

test("Chrome filters collapsed outline branches by title and restores the previous expansions", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1100, height: 800 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique du littoral";
  const westernPassage = "Le phare occidental s’allume parmi les dunes.";
  await loadShell(page);
  await importBook(
    page,
    title,
    Buffer.from(
      [
        "# Introduction",
        "Le carnet décrit les deux rives.",
        "# Inventaire",
        "## Balises",
        "La bouée signale le passage.",
        "# Côte orientale",
        "## Écho du port",
        "Le phare oriental domine les quais.",
        "## Moulin",
        "Les ailes du moulin tournent.",
        "# Côte occidentale",
        "## Écho du port",
        westernPassage,
      ].join("\n\n"),
    ),
  );
  await bookOpener(page, title).click();
  await reading(page).getByText("Le carnet décrit les deux rives.").waitFor();
  const outline = await openOutline(page);
  const inventaire = outline.getByRole("button", {
    name: "Sous-sections de Inventaire",
    exact: true,
  });
  await inventaire.click();
  await outline.getByRole("button", { name: "Balises", exact: true }).waitFor();
  const westernDisclosure = outline.getByRole("button", {
    name: "Sous-sections de Côte occidentale",
    exact: true,
  });
  assert.equal(await westernDisclosure.getAttribute("aria-expanded"), "false");

  const filter = outline.getByRole("searchbox", { name: "Filtrer les titres" });
  const filterToggle = outline.getByRole("button", {
    name: "Filtrer le sommaire",
  });
  assert.equal(await filter.isVisible(), false);
  await outline.locator(":scope > summary").focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await filterToggle.evaluate((button) => button === document.activeElement),
    true,
  );
  await page.keyboard.press("Enter");
  assert.equal(
    await filter.evaluate((field) => field === document.activeElement),
    true,
  );
  const initialUrl = page.url();
  await filter.pressSequentially("Cho dU PoR");
  const matches = outline.getByRole("button", {
    name: "Écho du port",
    exact: true,
  });
  const westernBranch = outline
    .getByRole("button", { name: "Côte occidentale", exact: true })
    .locator("../..");
  await matches.nth(1).waitFor();
  assert.equal(await matches.count(), 2);
  assert.equal(
    await westernBranch
      .getByRole("button", { name: "Écho du port", exact: true })
      .count(),
    1,
  );
  assert.equal(
    await outline
      .getByRole("button", { name: "Moulin", exact: true })
      .isVisible(),
    false,
  );

  await filter.fill("balises");
  await outline.getByRole("button", { name: "Balises", exact: true }).waitFor();
  await filter.fill("bouée");
  await outline
    .getByRole("status")
    .filter({ hasText: "Aucun titre ne correspond." })
    .waitFor();
  assert.equal(page.url(), initialUrl);
  await filter.press("Escape");
  assert.equal(await filter.inputValue(), "");
  assert.equal(await inventaire.getAttribute("aria-expanded"), "true");
  assert.equal(await westernDisclosure.getAttribute("aria-expanded"), "false");

  await filter.fill("echo du port");
  const westernMatch = westernBranch.getByRole("button", {
    name: "Écho du port",
    exact: true,
  });
  await westernMatch.press("Enter");
  await reading(page).getByText(westernPassage, { exact: true }).waitFor();
  await page.waitForURL((url) => url.href !== initialUrl);
  await westernMatch
    .and(outline.locator('[aria-current="location"]'))
    .waitFor();
  await filter.press("Escape");
  await westernMatch
    .and(outline.locator('[aria-current="location"]'))
    .waitFor();
  assert.equal(await inventaire.getAttribute("aria-expanded"), "true");
  assert.equal(await westernDisclosure.getAttribute("aria-expanded"), "true");
  await filter.fill("balises");
  await filterToggle.click();
  assert.equal(await filter.isVisible(), false);
  await filterToggle.click();
  assert.equal(await filter.inputValue(), "");
  assert.equal(await westernDisclosure.getAttribute("aria-expanded"), "true");
});

test("Chrome uses the outline filter by touch at 320 pixels while offline", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 560 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique des montagnes";
  const ridgeText = "Le sentier franchit la crête et descend vers le col.";
  await loadShell(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await importBook(
    page,
    title,
    Buffer.from(
      [
        "# Introduction",
        "Le carnet rassemble trois promenades.",
        "# Itinéraires",
        "## La crête 山",
        ridgeText,
        "## Le rivage 水",
        "Le sentier longe une rivière.",
      ].join("\n\n"),
    ),
  );
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await bookOpener(page, title).tap();
  await page.waitForFunction(
    () => document.activeElement?.id === "reader-title",
  );
  const outline = await openOutline(page);
  const filter = outline.getByRole("searchbox", { name: "Filtrer les titres" });
  const filterToggle = outline.getByRole("button", {
    name: "Filtrer le sommaire",
  });
  await filterToggle.tap();
  await filter.fill("山");
  const match = outline.getByRole("button", {
    name: "La crête 山",
    exact: true,
  });
  await match.waitFor();
  assert.ok(
    await filter.evaluate((field) => {
      const { left, right, top, bottom } = field.getBoundingClientRect();
      return (
        left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
      );
    }),
  );
  await outline.getByRole("button", { name: "Effacer le filtre" }).tap();
  assert.equal(await filter.inputValue(), "");
  assert.equal(await match.isVisible(), false);
  await filterToggle.tap();
  assert.equal(await filter.isVisible(), false);
  await filterToggle.tap();
  await filter.fill("山");
  await match.tap();
  await reading(page).getByText(ridgeText, { exact: true }).waitFor();
  await filter.waitFor({ state: "hidden" });
});

test("Chrome opens the outline on wide windows and keeps reading clear on narrow windows", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1100, height: 850 },
  });
  t.after(() => context.close());
  await context.addInitScript(() => {
    StorageManager.prototype.persisted = async () => true;
  });
  const page = await context.newPage();
  await loadShell(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const title = "Carnet de la passerelle";
  await importBook(
    page,
    title,
    Buffer.from(
      "# Rive\n\nUne barque traverse.\n\n# Passerelle\n\nLa rivière poursuit son chemin.",
    ),
  );
  await book(page, title).click();

  const wide = page.locator("#reader-layout > #reader-toc-panel[open]");
  await wide.getByRole("button", { name: "Passerelle", exact: true }).waitFor();
  const header = page.locator("#site-header");
  const toolbar = page.locator("#reader-toolbar");
  const library = page.locator("#reading-library-tab");
  const wideControls = [
    page.locator("#reader-settings > summary"),
    page.locator("#reader-bookmarks > summary"),
  ];
  const navigationBounds = (await library.boundingBox())!;
  const toolbarBounds = (await toolbar.boundingBox())!;
  assert.ok(
    navigationBounds.y + navigationBounds.height <= toolbarBounds.y + 1,
  );
  for (const control of wideControls) {
    const bounds = (await control.boundingBox())!;
    assert.ok(
      Math.abs(
        bounds.y +
          bounds.height / 2 -
          (toolbarBounds.y + toolbarBounds.height / 2),
      ) <= 2,
    );
  }
  assert.equal(
    await header.getByText("Disponible hors ligne", { exact: true }).count(),
    0,
  );
  await page.setViewportSize({ width: 320, height: 844 });
  const narrow = page.locator("#reader-toolbar > #reader-toc-panel");
  const narrowToggle = narrow.locator(":scope > summary");
  await narrowToggle.waitFor();
  const settingsToggle = page.locator("#reader-settings > summary");
  assert.equal(await page.locator("#reader-progress").count(), 0);
  assert.ok(
    (await toolbar.boundingBox())!.height <= 48,
    "The toolbar fits in a single compact row",
  );
  for (const control of [
    library,
    narrowToggle,
    settingsToggle,
    wideControls[1]!,
  ]) {
    const bounds = (await control.boundingBox())!;
    const report = `${control.toString()} ${JSON.stringify(bounds)}`;
    assert.ok(bounds.height >= 44 && bounds.width >= 44, report);
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320, report);
  }
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const target = narrow.getByRole("button", {
    name: "Passerelle",
    exact: true,
  });
  assert.equal(await target.isVisible(), false);
  await narrowToggle.click();
  await target.click();
  await reading(page).getByText("La rivière poursuit son chemin.").waitFor();
  assert.equal(await target.isVisible(), false);

  const fontSize = page.getByLabel("Taille du texte");
  const sectionMode = narrow.getByRole("checkbox", {
    name: "Lecture de Passerelle",
  });
  assert.equal(await fontSize.isVisible(), false);
  assert.equal(await sectionMode.isVisible(), false);
  await settingsToggle.click();
  await fontSize.waitFor();
  assert.equal(await sectionMode.isVisible(), false);
  await narrowToggle.click();
  await sectionMode.waitFor();
  await fontSize.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 320, height: 220 });
  const menu = narrow.locator("#reader-toc");
  const bounds = (await menu.boundingBox())!;
  assert.ok(bounds.y + bounds.height <= 220);
  await narrowToggle.press("Escape");
  assert.equal(
    await narrowToggle.evaluate((node) => node === document.activeElement),
    true,
  );
  assert.equal(await fontSize.isVisible(), false);
  assert.equal(await sectionMode.isVisible(), false);

  await page.setViewportSize({ width: 1100, height: 850 });
  await wide.getByRole("button", { name: "Passerelle", exact: true }).waitFor();
  await wide.getByRole("checkbox", { name: "Lecture de Passerelle" }).waitFor();
  assert.equal(await fontSize.isVisible(), false);
  assert.equal(await wide.isVisible(), true);
});

test("Chrome keeps an offline preparation error reachable in the compact reader header", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 660 },
    hasTouch: true,
  });
  t.after(() => context.close());
  await context.addInitScript(() => {
    StorageManager.prototype.persisted = async () => true;
    ServiceWorkerContainer.prototype.register = () =>
      new Promise((_resolve, reject) => {
        window.addEventListener(
          "fixture-offline-failure",
          () => reject(new Error("Échec simulé")),
          { once: true },
        );
      });
  });
  const page = await context.newPage();
  await loadShell(page);
  const status = page.locator("#offline-status");
  await status.getByText(/Préparation du mode hors ligne/u).waitFor();
  await importBook(page, atlas, atlasSource);
  await book(page, atlas).tap();
  await reading(page).getByText("Préface du carnet des belvédères.").waitFor();
  const fontToggle = page.locator("#reader-settings > summary");
  await fontToggle.tap();
  const fontSize = page.getByLabel("Taille du texte");
  await fontSize.waitFor();
  await page.evaluate(() =>
    window.dispatchEvent(new Event("fixture-offline-failure")),
  );
  const notification = page.locator("#notifications-toggle");
  await notification.waitFor();
  const header = page.locator("#site-header");
  for (const control of [
    notification,
    fontToggle,
    page.locator("#reading-library-tab"),
    page.locator("#reader-bookmarks > summary"),
  ]) {
    const bounds = (await control.boundingBox())!;
    const report = `${control.toString()} ${JSON.stringify(bounds)}`;
    assert.ok(bounds.width >= 44 && bounds.height >= 44, report);
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320, report);
  }
  await notification.tap();
  await page
    .locator("#notification-list")
    .getByText(/^Impossible de préparer le mode hors ligne\.$/u)
    .waitFor();
  await fontSize.waitFor({ state: "hidden" });
  await notification.press("Escape");
  assert.equal(
    await notification.evaluate((node) => node === document.activeElement),
    true,
  );
  assert.equal(await page.locator("#notifications").getAttribute("open"), null);

  const outline = await openOutline(page);
  await outline.getByRole("button", { name: east, exact: true }).tap();
  const call = reading(page).getByRole("link", { name: "Note du balcon" });
  await call.tap();
  await page.waitForFunction(() =>
    document.activeElement?.textContent?.includes(
      "Le balcon était autrefois un observatoire",
    ),
  );
  const headerBounds = (await header.boundingBox())!;
  assert.ok(
    await page.evaluate(
      (edge) => document.activeElement!.getBoundingClientRect().top >= edge - 1,
      headerBounds.y + headerBounds.height,
    ),
  );
  const returnToPassage = page.getByRole("button", {
    name: "Retour au passage",
  });
  await returnToPassage.waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "The compact reader does not scroll horizontally with the return button",
  );
  const skim = page.getByRole("button", { name: "Feuilleter", exact: true });
  const skimBounds = await skim.boundingBox();
  assert.ok(
    skimBounds && skimBounds.x >= 0 && skimBounds.x + skimBounds.width <= 320,
  );
  await returnToPassage.tap();
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Note du balcon",
  );
});

test("Chrome selects independent books and navigates a nested outline in canonical order", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1600 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await loadShell(page);
  await importBook(page, atlas, atlasSource);
  const other = "Récit sans sommaire";
  await importBook(
    page,
    other,
    Buffer.from("Un autre récit, sans un seul titre interne."),
  );
  await book(page, other).click();
  await reading(page)
    .getByText("Un autre récit, sans un seul titre interne.")
    .waitFor();
  await page.locator("#reading-library-tab").click();

  await book(page, atlas).click();
  await reading(page).getByText("Préface du carnet des belvédères.").waitFor();
  const previous = page.getByRole("button", { name: "Passage précédent" });
  const next = page.getByRole("button", { name: "Passage suivant" });
  assert.ok(await previous.isDisabled());

  const outline = await openOutline(page);
  const eastChildren = outline.getByLabel(`Sous-sections de ${east}`, {
    exact: true,
  });
  const westChildren = outline.getByLabel(`Sous-sections de ${west}`, {
    exact: true,
  });
  const eastBranch = eastChildren.locator("xpath=../..");
  const westBranch = westChildren.locator("xpath=../..");
  const eastPassage = eastBranch.getByRole("button", {
    name: "Passage",
    exact: true,
  });
  const selected = (label: string) =>
    outline
      .locator('button[aria-current="location"]')
      .and(outline.getByRole("button", { name: label, exact: true }));
  await next.click();
  await selected(east).waitFor();
  await next.click();
  await selected("Passage").waitFor();
  await previous.click();
  await selected(east).waitFor();
  await eastChildren.click();
  await eastPassage.waitFor({ state: "hidden" });
  assert.equal(await westBranch.locator("ul li").count(), 0);
  await westChildren.click();
  const westPassage = westBranch.getByRole("button", {
    name: "Passage",
    exact: true,
  });
  await westPassage.click();
  await reading(page)
    .getByText("Au passage de l’ouest, les pierres sont sombres.")
    .waitFor();
  await next.click();
  await reading(page)
    .getByText(/le balcon était autrefois un observatoire/iu)
    .waitFor();
  assert.ok(await next.isDisabled());
});

async function watchFragmentReads(page: Page) {
  await page.evaluate(() => {
    const names = ["fragments", "resources"];
    const original = IDBObjectStore.prototype.get;
    const originalAll = IDBObjectStore.prototype.getAll;
    const root = document.documentElement;
    const record = (store: string, method: string) => {
      if (names.includes(store)) {
        root.dataset.readerReads = `${root.dataset.readerReads ?? ""}${store}:${method} `;
      }
    };
    IDBObjectStore.prototype.get = function (query: IDBValidKey | IDBKeyRange) {
      record(this.name, "get");
      return original.call(this, query);
    };
    IDBObjectStore.prototype.getAll = function (query, count) {
      record(this.name, "getAll");
      return originalAll.call(this, query, count);
    };
  });
  return async () =>
    (await page.locator("html").getAttribute("data-reader-reads"))
      ?.trim()
      .split(/\s+/u) ?? [];
}

test("Chrome resolves note links and returns with only on-demand fragment and resource reads", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadShell(page);
  const prose = "Le ruisseau longe un mur de pierres.\n\n".repeat(32);
  const source = atlasSource
    .toString("utf8")
    .replace("# Jardin de l’est", `${prose}# Jardin de l’est`)
    .replace("## Passage {#passage-est}", `${prose}## Passage {#passage-est}`);
  await importBook(page, atlas, Buffer.from(source));
  const reads = await watchFragmentReads(page);
  await book(page, atlas).click();
  await reading(page).getByText("Préface du carnet des belvédères.").waitFor();
  assert.deepEqual(await reads(), ["fragments:get"]);

  await (
    await openOutline(page)
  )
    .getByRole("button", { name: east, exact: true })
    .click();
  await checkImageLoaded(page, "Croquis du jardin de l’est");
  assert.deepEqual(await reads(), [
    "fragments:get",
    "fragments:get",
    "resources:get",
  ]);

  const reference = reading(page).getByRole("link", { name: "Note du balcon" });
  await reference.click();
  const noteText = reading(page).getByText(
    /le balcon était autrefois un observatoire/iu,
  );
  await noteText.waitFor();
  await page.waitForFunction(() =>
    document.activeElement?.textContent?.includes(
      "Le balcon était autrefois un observatoire",
    ),
  );
  assert.deepEqual(await reads(), [
    "fragments:get",
    "fragments:get",
    "resources:get",
    "fragments:get",
  ]);
  await page.getByRole("button", { name: "Retour au passage" }).click();
  await reference.waitFor();
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Note du balcon",
  );
  await reference.click();
  await reading(page)
    .getByRole("link", { name: "Renvoyer vers l’appel du balcon" })
    .click();
  await reference.waitFor();
  await page
    .getByRole("button", { name: "Retour au passage" })
    .waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Note du balcon",
  );
  await checkImageLoaded(page, "Croquis du jardin de l’est");
  assert.equal(
    await reading(page)
      .getByRole("img", { name: "Croquis du jardin de l’ouest" })
      .count(),
    0,
  );
});

async function checkFocusedTitleBelowToolbar(
  page: Page,
  selector = "#reader-title",
) {
  await page.waitForFunction(
    (target) => document.activeElement?.matches(target),
    selector,
  );
  const layout = await page.evaluate(() => ({
    titleTop: document.activeElement!.getBoundingClientRect().top,
    toolbarBottom: document
      .querySelector(".reader-toolbar")!
      .getBoundingClientRect().bottom,
    viewportHeight: window.innerHeight,
  }));
  assert.ok(
    layout.titleTop >= layout.toolbarBottom - 1 &&
      layout.titleTop < layout.viewportHeight,
    `Focused title is outside the visible reading area: ${JSON.stringify(layout)}`,
  );
}

for (const layout of ["desktop", "touch"] as const) {
  test(`Chrome keeps deep section headings legible at every text size in ${layout} layout`, async (t) => {
    const context = await browser.newContext(
      layout === "touch"
        ? {
            viewport: { width: 390, height: 844 },
            hasTouch: true,
            isMobile: true,
          }
        : { viewport: { width: 1200, height: 850 } },
    );
    t.after(() => context.close());
    const page = await context.newPage();
    await loadShell(page);
    const title = "Carnet des sentiers";
    await importBook(
      page,
      title,
      Buffer.from(
        "#### Le sentier\n\nUne branche traverse le chemin.\n\n" +
          "##### Le ruisseau\n\nL’eau coule entre les pierres.\n\n" +
          "###### Le gué\n\n**La rive est ombragée.**",
      ),
    );
    await book(page, title).click();
    await reading(page).getByText("La rive est ombragée.").waitFor();
    const headingSizes = () =>
      reading(page).evaluate((article) =>
        ["p strong", "h6", "h5", "h4"].map((selector) =>
          Number.parseFloat(
            getComputedStyle(article.querySelector(selector)!).fontSize,
          ),
        ),
      );
    const assertHierarchy = (sizes: number[]) => {
      assert.ok(
        sizes.slice(1).every((size, index) => size > sizes[index]!),
        `Expected body < h6 < h5 < h4, received ${sizes.join(", ")} px`,
      );
    };
    assertHierarchy(await headingSizes());

    await page.locator("#reader-settings > summary").click();
    const slider = page.getByLabel("Taille du texte");
    await slider.press("Home");
    const small = await headingSizes();
    assertHierarchy(small);
    await slider.press("End");
    const large = await headingSizes();
    assertHierarchy(large);
    assert.ok(large.every((size, index) => size > small[index]!));
  });
}

test("Chrome with a touch viewport reloads the current route and font size in a new offline tab", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await loadShell(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const prolongedPreface = Array.from(
    { length: 24 },
    (_, index) =>
      `Paragraphe de repérage ${index + 1}. Le promeneur note des détails sur le paysage et attend le prochain rayon de soleil.`,
  ).join("\n\n");
  await importBook(
    page,
    atlas,
    Buffer.concat([Buffer.from(`${prolongedPreface}\n\n`), atlasSource]),
  );
  await book(page, atlas).tap();
  await reading(page).getByText("Préface du carnet des belvédères.").waitFor();
  await checkFocusedTitleBelowToolbar(page);

  await (
    await openOutline(page)
  )
    .getByRole("button", { name: east, exact: true })
    .tap();
  await reading(page)
    .getByText(/le jardin de l’est possède un texte propre/iu)
    .waitFor();
  await checkFocusedTitleBelowToolbar(
    page,
    "#fragment-preview :is(h1,h2,h3,h4,h5,h6)",
  );
  const outline = await openOutline(page);
  await outline.getByLabel(`Sous-sections de ${east}`, { exact: true }).tap();
  await outline.getByLabel("Sous-sections de Passage", { exact: true }).tap();
  await outline
    .getByRole("button", { name: "Terrasse haute", exact: true })
    .tap();

  const text = reading(page).getByText(terraceText, { exact: true });
  await text.waitFor();
  assert.ok(await reading(page).getByRole("table").isVisible());
  const fontSize = page.locator("#reader-font-size");
  const sizeBefore = await text.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
  await page.locator("#reader-settings > summary").tap();
  await fontSize.press("End");
  await page.waitForFunction((baseline) => {
    const article = document.querySelector("#fragment-preview");
    return (
      article !== null &&
      Number.parseFloat(getComputedStyle(article).fontSize) > baseline
    );
  }, sizeBefore);
  await fontSize.press("Home");
  assert.equal(await fontSize.inputValue(), "14");
  await page.waitForFunction((baseline) => {
    const article = document.querySelector("#fragment-preview");
    return (
      article !== null &&
      Number.parseFloat(getComputedStyle(article).fontSize) < baseline
    );
  }, sizeBefore);
  await text.tap();
  assert.equal(await fontSize.isVisible(), false);

  const route = page.url();
  assert.notEqual(route, `${origin}/`);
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
  await loadShell(reopened, route);
  await reopened.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  const restored = reading(reopened).getByText(terraceText, { exact: true });
  await restored.waitFor();
  assert.equal(await reopened.locator("#reader-font-size").inputValue(), "14");
  assert.ok(
    (await restored.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    )) < sizeBefore,
  );
});

async function seedLegacyCatalog(
  page: Page,
  title: string,
  legacyOpening = false,
) {
  const raster = /data:image\/png;base64,([A-Za-z0-9+/=]+)/u.exec(
    atlasSource.toString("utf8"),
  )?.[1];
  assert.ok(raster);
  const bytes = Array.from(Buffer.from(raster, "base64"));

  // Give the native IndexedDB API the real origin before loading any B03 code.
  await page.route(
    `${origin}/`,
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Legacy catalog fixture</title>",
      }),
    { times: 1 },
  );
  await loadShell(page);
  await page.evaluate(
    async ({ title: name, bytes: rasterBytes, legacyOpening: oldOpening }) => {
      const stores = ["catalog", "manifests", "fragments", "resources"];
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("blacture-library", 1);
        request.onupgradeneeded = () => {
          for (const store of stores) request.result.createObjectStore(store);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const workId = "legacy-catalog-work";
      const editionId = "legacy-catalog-edition";
      const key = JSON.stringify([workId, editionId]);
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = database.transaction(stores, "readwrite");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          tx.objectStore("catalog").add(
            {
              key,
              title: name,
              firstFragmentId: "legacy-first",
              resourceBytes: rasterBytes.length,
            },
            key,
          );
          tx.objectStore("manifests").add(
            {
              schemaVersion: 1,
              workId,
              editionId,
              title: name,
              sections: [
                {
                  id: oldOpening ? "section-prelude" : "s-first",
                  parentId: null,
                  title: "Section ancienne",
                  level: 1,
                  fragmentIds: ["legacy-first"],
                },
                {
                  id: "s-absent",
                  parentId: null,
                  title: oldOpening ? "Chapitre du vallon" : "Section absente",
                  level: 1,
                  fragmentIds: ["legacy-absent"],
                },
              ],
              destinations: {},
              diagnostics: [],
            },
            key,
          );
          tx.objectStore("fragments").add(
            {
              id: "legacy-first",
              sectionId: oldOpening ? "section-prelude" : "s-first",
              blockIds: ["legacy-line"],
              resourceIds: oldOpening ? [] : ["legacy-png"],
              html: oldOpening
                ? '<p data-block-id="legacy-line">::: {.front-matter}</p>'
                : '<p data-block-id="legacy-line">Texte conservé de B02.</p><img alt="Dessin ancien" data-resource-id="legacy-png">',
            },
            [key, "legacy-first"],
          );
          if (oldOpening)
            tx.objectStore("fragments").add(
              {
                id: "legacy-absent",
                sectionId: "s-absent",
                blockIds: [
                  "legacy-title",
                  "legacy-second-line",
                  "legacy-close",
                ],
                resourceIds: [],
                html: '<h1 data-block-id="legacy-title">Chapitre du vallon</h1><p data-block-id="legacy-second-line">Le sentier longe les jardins.</p><p data-block-id="legacy-close">:::</p>',
              },
              [key, "legacy-absent"],
            );
          tx.objectStore("resources").add(
            {
              id: "legacy-png",
              mimeType: "image/png",
              bytes: new Uint8Array(rasterBytes),
            },
            [key, "legacy-png"],
          );
        });
      } finally {
        database.close();
      }
    },
    { title, bytes, legacyOpening },
  );
}

test("Chrome reads a B02 library database and recovers from an unavailable fragment", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  const name = "Carnet importé par B02";
  await seedLegacyCatalog(page, name);
  await loadShell(page);
  await book(page, name).click();
  await reading(page)
    .getByText("Texte conservé de B02.", { exact: true })
    .waitFor();
  await checkImageLoaded(page, "Dessin ancien");

  const outline = await openOutline(page);
  await outline.getByRole("button", { name: "Section absente" }).click();
  await page
    .locator("#reader-status")
    .getByText(/introuvable|indisponible|impossible|absent/iu)
    .waitFor();
  await page.locator("#reading-library-tab").click();
  await bookOpener(page, name).click();
  await reading(page)
    .getByText("Texte conservé de B02.", { exact: true })
    .waitFor();
});

test("Chrome hides an old paired Pandoc opening and shows its text immediately offline", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 560 },
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const name = "Édition fictive déjà importée";
  await seedLegacyCatalog(page, name, true);
  await loadShell(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await book(page, name).tap();
  await reading(page)
    .getByRole("heading", { name: "Chapitre du vallon" })
    .waitFor();
  const displayed = reading(page).getByText("Le sentier longe les jardins.");
  await displayed.waitFor();
  assert.equal(
    await displayed.getAttribute("data-block-id"),
    "legacy-second-line",
  );
  assert.ok(
    await displayed.evaluate((node) => {
      const toolbar = document.querySelector("#reader-toolbar");
      const { top, bottom } = node.getBoundingClientRect();
      return (
        top >= (toolbar?.getBoundingClientRect().bottom ?? 0) &&
        bottom <= innerHeight
      );
    }),
  );
  const open = reading(page).locator('[data-block-id="legacy-line"][hidden]');
  const close = reading(page).locator('[data-block-id="legacy-close"][hidden]');
  assert.equal(await open.textContent(), "::: {.front-matter}");
  assert.equal(await close.textContent(), ":::");
  assert.equal(await open.isVisible(), false);
  assert.equal(await close.isVisible(), false);
});
