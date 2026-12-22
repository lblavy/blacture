import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import {
  bookActions,
  bookOpener,
  chooseImport,
  closeSettings,
  openSettings,
  recentBook,
} from "./library-actions.ts";

const title = "Carnet synthétique de la source";
const section = "Atelier des pages";
const passage = "Les feuilles du carnet sèchent sur le rebord de la fenêtre.";
const viewport = { width: 390, height: 844 };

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

test("Apparence s’ouvre par défaut et respecte le repli manuel à la réouverture", async (t) => {
  const page = await browser.newPage({ viewport, hasTouch: true });
  t.after(() => page.close());
  await page.goto(origin);
  const dialog = await openSettings(page);
  const mode = dialog.locator("#appearance-mode");
  assert.ok(await mode.isVisible(), "Apparence doit être déplié à l’ouverture");
  await dialog.locator("#appearance-panel > summary").click();
  await closeSettings(page);
  await openSettings(page);
  assert.ok(await mode.isHidden());
});

async function appearanceSettings(page: Page) {
  const dialog = await openSettings(page);
  const mode = dialog.locator("#appearance-mode");
  if (!(await mode.isVisible()))
    await dialog.locator("#appearance-panel > summary").click();
  return {
    mode,
    style: dialog.locator("#appearance-style"),
    decor: dialog.locator("#appearance-decor"),
    readingBackground: dialog.locator("#appearance-reading-background"),
    textVeil: dialog.locator("#appearance-text-veil"),
  };
}

function waitForPalette(page: Page, palette: "day" | "night") {
  return page
    .locator(`html[data-appearance="${palette}"]`)
    .waitFor({ state: "attached" });
}

function background(locator: Locator, pseudo?: string) {
  return locator.evaluate((element, selector) => {
    const style = getComputedStyle(element, selector);
    if (
      selector &&
      (style.content === "none" ||
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.opacity === "0")
    )
      return "none";
    return style.backgroundImage;
  }, pseudo);
}

function overflows(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
}

function surfaceColor(locator: Locator) {
  return locator.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
}

test("Chrome relie l’onglet actif au panneau Esprit Mediblation en Jour et en Nuit", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1100, height: 840 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await importBook(page);
  const panel = page.locator(".site-header");
  const library = panel.locator(".reading-tab-library");
  const book = panel.locator(".reading-tab").filter({ hasText: title });

  for (const palette of ["day", "night"] as const) {
    const controls = await appearanceSettings(page);
    await controls.style.selectOption("mediblation");
    await controls.mode.selectOption(palette);
    await waitForPalette(page, palette);
    await closeSettings(page);

    const current = page.locator('.reading-tab:has([aria-current="page"])');
    const paper = await surfaceColor(panel);
    const idle = await surfaceColor(library);
    assert.notEqual(idle, paper);
    assert.equal(await surfaceColor(current), paper);
    assert.notEqual(
      await library.evaluate((tab) => getComputedStyle(tab).borderBottomColor),
      "rgba(0, 0, 0, 0)",
    );

    await library.getByRole("button").click();
    await page.locator("#library").waitFor();
    assert.equal(await surfaceColor(library), paper);
    assert.equal(await surfaceColor(book), idle);
    await book.getByRole("button", { name: title, exact: true }).click();
    await page.locator("#reader").waitFor();
  }
});

function surfaceAlpha(locator: Locator) {
  return locator.evaluate((element) => {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    context.fillStyle = getComputedStyle(element).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3]!;
  });
}

async function importBook(page: Page) {
  const paragraphs = Array.from({ length: 22 }, (_, index) =>
    `Paragraphe ${index + 1}. Sur la rive, les promeneurs marchent le long du mur de briques qui longe la source. `.repeat(
      3,
    ),
  );
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(
      [
        "# Le sentier",
        "[Aller à l’atelier](#atelier)",
        `## ${section} {#atelier}`,
        ...paragraphs.slice(0, 10),
        passage,
        ...paragraphs.slice(10),
      ].join("\n\n"),
    ),
  });
  await bookOpener(page, title).click();
  await page.getByRole("link", { name: "Aller à l’atelier" }).waitFor();
}

for (const { time, before, after, localHour } of [
  {
    time: "2026-06-05T16:59:00Z",
    before: "day",
    after: "night",
    localHour: 19,
  },
  { time: "2026-06-06T05:59:00Z", before: "night", after: "day", localHour: 8 },
] as const) {
  test(`Chrome bascule en mode automatique à ${localHour} h sans recharger`, async (t) => {
    const context = await browser.newContext({
      timezoneId: "Europe/Paris",
      viewport: { width: 1100, height: 840 },
    });
    t.after(() => context.close());
    const page = await context.newPage();
    await page.clock.install({ time: new Date(time) });
    await page.goto(origin);
    const scenery = page.locator("#library-scenery");
    const themeColor = page.locator('meta[name="theme-color"]');
    await waitForPalette(page, before);
    const dayOrNight = await background(scenery);
    assert.match(dayOrNight, new RegExp(`garden-${before}\\.webp`, "u"));
    const beforeColor = await themeColor.getAttribute("content");
    const controls = await appearanceSettings(page);
    assert.equal(await controls.mode.inputValue(), "auto");
    await page.evaluate(() => {
      document.documentElement.dataset.appearanceTest = "same-document";
    });
    await page.clock.fastForward(60_000);
    await waitForPalette(page, after);
    assert.equal(await controls.mode.inputValue(), "auto");
    assert.match(
      await background(scenery),
      new RegExp(`garden-${after}\\.webp`, "u"),
    );
    assert.notEqual(await themeColor.getAttribute("content"), beforeColor);
    assert.equal(
      await page.locator("html").getAttribute("data-appearance-test"),
      "same-document",
    );
  });
}

test("Chrome déplace le décor du livre courant à la colonne latérale selon la largeur", async (t) => {
  const context = await browser.newContext({ viewport, hasTouch: true });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await importBook(page);
  await page.locator("#reading-library-tab").click();
  const card = recentBook(page, title);
  await card.waitFor();
  const scenery = page.locator("#library-scenery");
  const controls = await appearanceSettings(page);
  await controls.mode.selectOption("day");
  assert.match(await background(card, "::before"), /garden-day\.webp/u);
  const progress = card.locator(".recent-reading-progress");
  assert.equal(
    await progress.evaluate((element) => getComputedStyle(element).color),
    await page.locator("html").evaluate((root) => getComputedStyle(root).color),
  );
  await controls.mode.selectOption("night");
  await controls.decor.selectOption("library");
  await closeSettings(page);

  assert.equal(await scenery.isVisible(), false);
  assert.match(await background(card, "::before"), /library-night\.webp/u);
  assert.equal(await overflows(page), false);

  await page.setViewportSize({ width: 991, height: viewport.height });
  assert.equal(await scenery.isVisible(), false);
  await page.setViewportSize({ width: 992, height: viewport.height });
  await scenery.waitFor();
  assert.match(await background(scenery), /library-night\.webp/u);
  assert.doesNotMatch(await background(card, "::before"), /\.webp/u);
  const cardBox = await card.boundingBox();
  const imageBox = await scenery.boundingBox();
  assert.ok(cardBox && imageBox);
  assert.ok(imageBox.x >= cardBox.x + cardBox.width - 1);
  assert.ok(imageBox.y < cardBox.y + cardBox.height);
  assert.equal(await overflows(page), false);

  for (let index = 1; index <= 8; index += 1) {
    const name = `Ouvrage de contrôle ${index}`;
    await chooseImport(page, {
      name: `${name}.md`,
      mimeType: "text/markdown",
      buffer: Buffer.from(`# ${name}\n\nUne lecture synthétique.`),
    });
    await page.getByRole("button", { name, exact: true }).waitFor();
  }
  const booksEnd = (await page.locator("#catalog").boundingBox())!;
  const tallImage = (await scenery.boundingBox())!;
  assert.ok(tallImage.y + tallImage.height >= booksEnd.y + booksEnd.height - 1);
  assert.equal(
    await scenery.evaluate((art) => getComputedStyle(art).backgroundSize),
    "cover",
  );

  await appearanceSettings(page);
  await controls.decor.selectOption("plain");
  await closeSettings(page);
  await scenery.waitFor({ state: "hidden" });
  await page.setViewportSize(viewport);
  assert.doesNotMatch(await background(card, "::before"), /\.webp/u);
});

test("Chrome révèle une seule scène de jardin sous le catalogue et ses surfaces", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 800 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await importBook(page);
  await page.locator("#reading-library-tab").click();
  const secondBook = "Carnet du jardin voilé";
  await chooseImport(page, {
    name: `${secondBook}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from("# Au bord de l’eau\n\nUne promenade dans le jardin."),
  });
  await bookOpener(page, secondBook).waitFor();
  const library = page.locator("#library");
  const scenery = page.locator("#library-scenery");
  const catalog = page.locator(".catalog-list");
  const card = recentBook(page, title);
  const controls = await appearanceSettings(page);
  await controls.mode.selectOption("day");
  assert.equal(await background(library, "::before"), "none");
  await controls.style.selectOption("mediblation");
  await closeSettings(page);
  const dayBackdrop = await background(library, "::before");
  assert.match(dayBackdrop, /garden-wide-day\.webp/u);
  assert.equal(await scenery.isVisible(), false);
  const surfaces = await library.evaluate((element) => {
    const content = element.querySelector<HTMLElement>(".library-content")!;
    const catalog = element.querySelector<HTMLElement>(".catalog-list")!;
    const card = element.querySelector<HTMLElement>(".recent-reading")!;
    return {
      backdropTop: getComputedStyle(element, "::before").top,
      contentFill: getComputedStyle(content).backgroundColor,
      footerContent: getComputedStyle(content, "::after").content,
      footerSpace:
        element.getBoundingClientRect().bottom -
        catalog.getBoundingClientRect().bottom,
      topSpace:
        card.getBoundingClientRect().top - element.getBoundingClientRect().top,
    };
  });
  assert.equal(surfaces.backdropTop, "0px");
  assert.equal(surfaces.contentFill, "rgba(0, 0, 0, 0)");
  assert.equal(surfaces.footerContent, "none");
  assert.ok(surfaces.footerSpace > 80);
  assert.ok(surfaces.topSpace > 0);
  assert.match(await background(catalog), /linear-gradient/u);
  assert.equal(
    await library.evaluate(
      (element) => getComputedStyle(element, "::before").opacity,
    ),
    "1",
  );
  assert.match(await background(card, "::before"), /linear-gradient/u);
  assert.doesNotMatch(await background(card, "::before"), /url\(/u);
  assert.match(
    await card.evaluate(
      (element) => getComputedStyle(element, "::before").maskImage,
    ),
    /linear-gradient/u,
  );

  await page.setViewportSize(viewport);
  assert.equal(await scenery.isVisible(), false);
  assert.match(await background(card, "::before"), /linear-gradient/u);
  assert.match(await background(catalog), /linear-gradient/u);
  assert.match(await background(library, "::before"), /garden-wide-day\.webp/u);
  assert.equal(await overflows(page), false);

  await appearanceSettings(page);
  await controls.mode.selectOption("night");
  await closeSettings(page);
  const nightBackdrop = await background(library, "::before");
  assert.match(nightBackdrop, /garden-wide-night\.webp/u);
  assert.match(await background(card, "::before"), /linear-gradient/u);
  assert.match(await background(catalog), /linear-gradient/u);
  await context.setOffline(true);
  const backdrops = [dayBackdrop, nightBackdrop].map(
    (value) => /url\("?([^"()]+)"?\)/u.exec(value)![1]!,
  );
  await page.evaluate(async (sources) => {
    for (const source of sources) {
      const image = new Image();
      image.src = source;
      await image.decode();
    }
  }, backdrops);
  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(await background(library, "::before"), "none");
  await page.emulateMedia({ forcedColors: "none" });
  await appearanceSettings(page);
  await controls.decor.selectOption("plain");
  assert.equal(await background(library, "::before"), "none");
});

test("Chrome garde le jardin jusqu’en bas et le catalogue sur toute la largeur", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1313, height: 922 },
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  const controls = await appearanceSettings(page);
  await controls.mode.selectOption("day");
  await controls.style.selectOption("mediblation");
  await closeSettings(page);
  await importBook(page);
  await page.locator("#reading-library-tab").click();
  const library = page.locator("#library");
  await library.waitFor();
  const sceneBottom = await library.evaluate(
    (element) => element.getBoundingClientRect().bottom,
  );

  const additionalTitles = Array.from(
    { length: 8 },
    (_, index) =>
      `Le cahier des jardins, des montagnes et des rivières ${index + 1}`,
  );
  for (const book of additionalTitles) {
    await chooseImport(page, {
      name: `${book}.md`,
      mimeType: "text/markdown",
      buffer: Buffer.from(`# ${book}\n\nUne lecture synthétique.`),
    });
    await bookOpener(page, book).waitFor();
  }
  for (const book of additionalTitles.slice(0, 3)) {
    await bookOpener(page, book).click();
    await page.locator("#fragment-preview").waitFor();
    await page.locator("#reading-library-tab").click();
  }

  const widths = [];
  for (const width of [1313, 966, 390, 320]) {
    await page.setViewportSize({ width, height: 922 });
    const catalogueGutter = await library.evaluate((element) => {
      const catalog = element.querySelector<HTMLElement>("#catalog")!;
      return Math.round(
        element.getBoundingClientRect().right -
          catalog.getBoundingClientRect().right,
      );
    });
    const scenery = await page.locator("#library-scenery").isVisible();
    const closedOverflow = await overflows(page);
    const menuOverflows = [];
    for (const book of [additionalTitles[2]!, additionalTitles.at(-1)!]) {
      const trigger = bookActions(page, book);
      await trigger.click();
      const menu = trigger.locator("..").locator(".catalog-menu");
      await menu.waitFor();
      const box = (await menu.boundingBox())!;
      menuOverflows.push(
        box.x < -1 || box.x + box.width > width + 1 || (await overflows(page)),
      );
      await trigger.click();
    }
    widths.push({
      width,
      catalogueGutter,
      scenery,
      closedOverflow,
      menuOverflows,
    });
  }
  assert.ok(
    sceneBottom >= 921,
    `Le décor s’arrête à ${sceneBottom} px pour 922 px de fenêtre.`,
  );
  for (const width of widths) {
    assert.ok(width.catalogueGutter <= 24, JSON.stringify(width));
    assert.equal(width.scenery, false, JSON.stringify(width));
    assert.equal(width.closedOverflow, false, JSON.stringify(width));
    assert.deepEqual(
      width.menuOverflows,
      [false, false],
      JSON.stringify(width),
    );
  }
});

test("Chrome permet de rendre le texte opaque tout en gardant le sommaire voilé", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 800 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await importBook(page);
  await page.getByRole("link", { name: "Aller à l’atelier" }).click();
  await page.getByRole("heading", { name: section, exact: true }).waitFor();
  const route = page.url();
  const controls = await appearanceSettings(page);
  const root = page.locator("html");
  const sheet = page.locator(".reader-sheet");
  const outline = page.locator("#reader-toc-panel");
  const outlineBody = outline.locator(".reader-outline-body");
  const toc = outline.locator("#reader-toc");
  const textOpacity = () => root.getAttribute("data-reading-text-veil");

  await controls.mode.selectOption("day");
  assert.equal(await controls.textVeil.isVisible(), false);
  assert.equal(await textOpacity(), null);
  await controls.style.selectOption("mediblation");
  assert.equal(await controls.textVeil.isVisible(), true);
  assert.equal(await controls.textVeil.inputValue(), "transparent");
  assert.equal(await textOpacity(), "transparent");
  assert.equal(
    await page
      .locator(".reader-scenery")
      .evaluate((element) => getComputedStyle(element, "::before").opacity),
    "1",
  );
  const textColor = await surfaceColor(sheet);
  const outlineColor = await surfaceColor(outline);
  const outlineAlpha = await surfaceAlpha(outline);
  assert.ok(outlineAlpha > 0 && outlineAlpha < 255);
  assert.equal(await surfaceAlpha(sheet), outlineAlpha);
  assert.equal(await surfaceColor(outlineBody), "rgba(0, 0, 0, 0)");
  assert.equal(await background(outlineBody), "none");
  assert.equal(await surfaceColor(toc), "rgba(0, 0, 0, 0)");
  assert.equal(
    await surfaceColor(
      toc.locator(".outline-navigation:not([aria-current])").first(),
    ),
    "rgba(0, 0, 0, 0)",
  );

  await controls.textVeil.selectOption("opaque");
  assert.equal(await textOpacity(), "opaque");
  const opaqueColor = await surfaceColor(sheet);
  assert.notEqual(opaqueColor, textColor);
  assert.equal(await surfaceAlpha(sheet), 255);
  assert.equal(await surfaceColor(outline), outlineColor);
  await controls.readingBackground.selectOption("paper");
  assert.equal(await controls.textVeil.isVisible(), false);
  assert.equal(await textOpacity(), null);
  await controls.readingBackground.selectOption("wash");
  assert.equal(await controls.textVeil.inputValue(), "opaque");
  await closeSettings(page);

  await page.setViewportSize(viewport);
  await page.locator(".reader-toolbar > #reader-toc-panel").waitFor();
  await outline.locator("summary").click();
  assert.match(await background(outlineBody), /library-day\.webp/u);
  assert.equal(await surfaceColor(toc), "rgba(0, 0, 0, 0)");

  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  await reopened.goto(route);
  await reopened.waitForFunction(
    () => !navigator.onLine && Boolean(navigator.serviceWorker.controller),
  );
  assert.equal(
    await (await appearanceSettings(reopened)).textVeil.inputValue(),
    "opaque",
  );
  assert.equal(
    await surfaceColor(reopened.locator(".reader-sheet")),
    opaqueColor,
  );
});

test("Chrome conserve le passage en changeant de style et restaure le fond de lecture hors ligne", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 800 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("blacture-appearance-paper", "fibrous");
  });
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await importBook(page);
  await page.getByRole("link", { name: "Aller à l’atelier" }).click();
  const reader = page.getByRole("article", { name: "Contenu de l’ouvrage" });
  const target = reader.getByText(passage, { exact: true });
  await target.waitFor();
  const route = page.url();
  await target.scrollIntoViewIfNeeded();
  const top = await target.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  const controls = await appearanceSettings(page);
  const root = page.locator("html");
  const themeColor = page.locator('meta[name="theme-color"]');
  const sheet = page.locator(".reader-sheet");
  const backdrop = page.locator(".reader-scenery");

  await controls.mode.selectOption("day");
  assert.equal(await controls.style.inputValue(), "classic");
  assert.equal(await root.getAttribute("data-appearance-style"), "classic");
  assert.equal(await controls.readingBackground.isVisible(), false);
  assert.equal(await themeColor.getAttribute("content"), "#f6f1e6");
  assert.equal(await background(sheet, "::before"), "none");
  assert.equal(await background(backdrop, "::before"), "none");
  const classicColor = await surfaceColor(root);

  await controls.style.selectOption("mediblation");
  assert.equal(await root.getAttribute("data-appearance-style"), "mediblation");
  assert.equal(await controls.mode.inputValue(), "day");
  assert.equal(await controls.readingBackground.inputValue(), "wash");
  assert.equal(await themeColor.getAttribute("content"), "#f6eedd");
  assert.notEqual(await surfaceColor(root), classicColor);
  assert.match(await background(sheet, "::before"), /paper-soft\.webp/u);
  assert.match(await background(backdrop, "::before"), /library-day\.webp/u);
  const daySurface = await surfaceColor(sheet);
  const outline = page.locator("#reader-toc-panel");
  assert.equal(await surfaceAlpha(outline), await surfaceAlpha(sheet));

  await controls.mode.selectOption("night");
  assert.equal(await themeColor.getAttribute("content"), "#26251f");
  const nightPaper = await background(sheet, "::before");
  assert.match(nightPaper, /paper-soft\.webp/u);
  assert.notEqual(await surfaceColor(sheet), daySurface);
  const nightScene = await background(backdrop, "::before");
  assert.match(nightScene, /library-night\.webp/u);

  await controls.readingBackground.selectOption("paper");
  assert.match(await background(sheet, "::before"), /paper-soft\.webp/u);
  assert.equal(await background(backdrop, "::before"), "none");
  assert.doesNotMatch(await surfaceColor(outline), /\//u);
  await controls.style.selectOption("classic");
  assert.equal(await controls.readingBackground.isVisible(), false);
  assert.equal(await background(sheet, "::before"), "none");
  assert.equal(await background(backdrop, "::before"), "none");
  await controls.style.selectOption("mediblation");
  assert.equal(await controls.readingBackground.inputValue(), "paper");
  await controls.readingBackground.selectOption("wash");
  await controls.decor.selectOption("library");
  assert.equal(await page.locator("#library-scenery").isVisible(), false);
  await closeSettings(page);
  assert.equal(page.url(), route);
  const currentTop = await target.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  assert.ok(
    Math.abs(currentTop - top) <= 5,
    `Le passage s’est déplacé de ${currentTop - top} px`,
  );

  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  await reopened.goto(route);
  await reopened.waitForFunction(
    () => !navigator.onLine && Boolean(navigator.serviceWorker.controller),
  );
  await reopened.getByRole("heading", { name: section, exact: true }).waitFor();
  await waitForPalette(reopened, "night");
  const restored = await appearanceSettings(reopened);
  assert.equal(await restored.mode.inputValue(), "night");
  assert.equal(await restored.style.inputValue(), "mediblation");
  assert.equal(await restored.decor.inputValue(), "library");
  assert.equal(await restored.readingBackground.inputValue(), "wash");
  assert.equal(
    await background(reopened.locator(".reader-sheet"), "::before"),
    nightPaper,
  );
  assert.equal(
    await background(reopened.locator(".reader-scenery"), "::before"),
    nightScene,
  );
  const assets = [nightPaper, nightScene].flatMap((value) =>
    [...value.matchAll(/url\("?([^"()]+\.webp)"?\)/gu)].map(
      (match) => match[1]!,
    ),
  );
  assert.equal(assets.length, 2);
  const loaded = await reopened.evaluate(async (sources) => {
    return Promise.all(
      sources.map(async (source) => {
        const image = new Image();
        image.src = source;
        await image.decode();
        return image.naturalWidth > 0;
      }),
    );
  }, assets);
  assert.deepEqual(loaded, [true, true]);
});

test("Chrome garde le décor voilé en fenêtre étroite et y replie le décor en marge sur le papier", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 800 },
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await importBook(page);
  const controls = await appearanceSettings(page);
  await controls.mode.selectOption("day");
  await controls.style.selectOption("mediblation");
  await controls.readingBackground.selectOption("edges");
  const backdrop = page.locator(".reader-scenery");
  const sheet = page.locator(".reader-sheet");
  assert.match(await background(backdrop, "::before"), /library-day\.webp/u);

  await closeSettings(page);
  await page.setViewportSize(viewport);
  assert.equal(await overflows(page), false);
  assert.equal(await background(backdrop, "::before"), "none");
  assert.match(await background(sheet, "::before"), /paper-soft\.webp/u);

  await appearanceSettings(page);
  assert.equal(await controls.readingBackground.inputValue(), "edges");
  await controls.readingBackground.selectOption("wash");
  await closeSettings(page);
  assert.match(await background(backdrop, "::before"), /library-day\.webp/u);
  assert.equal(await overflows(page), false);
  const compactOutline = page.locator("#reader-toc-panel .reader-outline-body");
  assert.match(await background(compactOutline), /library-day\.webp/u);
  assert.equal(
    await page
      .getByRole("heading", { name: "Le sentier", exact: true })
      .count(),
    1,
  );

  const narrowVeil = await surfaceColor(sheet);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.locator("#reader-split").waitFor();
  assert.notEqual(await surfaceColor(sheet), narrowVeil);

  await page.emulateMedia({ forcedColors: "active" });
  assert.ok(
    !(await backdrop.isVisible()) ||
      (await background(backdrop, "::before")) === "none",
    "Le décor de lecture doit disparaître en contraste forcé",
  );
  assert.equal(await background(sheet, "::before"), "none");
  await page.setViewportSize(viewport);
  assert.equal(await background(compactOutline), "none");
});

test("Chrome charge le favicon et les icônes de l’application installable hors ligne", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await openSettings(page);
  const controls = await appearanceSettings(page);
  const visibleLogos = () =>
    page
      .locator(".site-header h1 .brand-mark, #settings-title .brand-mark")
      .evaluateAll(async (images) =>
        Promise.all(
          images.map(async (element) => {
            const asset = /^url\("(.*)"\)$/u.exec(
              getComputedStyle(element).backgroundImage,
            );
            if (!asset?.[1]) return;
            const image = new Image();
            image.src = asset[1];
            await image.decode();
            return {
              path: new URL(image.src).pathname,
              isSquare:
                image.naturalWidth > 0 &&
                image.naturalWidth === image.naturalHeight,
            };
          }),
        ),
      );
  await controls.mode.selectOption("day");
  assert.deepEqual(await visibleLogos(), [
    { path: "/appearance/sage-circle.webp", isSquare: true },
    { path: "/appearance/sage-circle.webp", isSquare: true },
  ]);
  await controls.mode.selectOption("night");
  assert.deepEqual(await visibleLogos(), [
    { path: "/appearance/sage-circle-night.webp", isSquare: true },
    { path: "/appearance/sage-circle-night.webp", isSquare: true },
  ]);
  const assets = await page.evaluate(async () => {
    const manifestUrl = document.querySelector<HTMLLinkElement>(
      'link[rel="manifest"]',
    )!.href;
    const favicon =
      document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href;
    const response = await fetch(manifestUrl);
    const data = (await response.json()) as {
      id: string;
      scope: string;
      start_url: string;
      icons: { src: string; purpose?: string }[];
    };
    const icons = await Promise.all(
      [{ src: favicon, purpose: "favicon" }, ...data.icons].map(
        async ({ src, purpose }) => {
          const url = new URL(src, manifestUrl);
          const image = new Image();
          image.src = url.href;
          await image.decode();
          const size = image.naturalWidth;
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = size;
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          const { data: pixels } = context.getImageData(0, 0, size, size);
          let first = size;
          let last = -1;
          for (let pixel = 0; pixel < pixels.length / 4; pixel++) {
            if (pixels[pixel * 4 + 3]! < 32) continue;
            const row = Math.floor(pixel / size);
            first = Math.min(first, row);
            last = Math.max(last, row);
          }
          return {
            file: url.pathname.split("/").at(-1),
            size,
            fill: (last - first + 1) / size,
            purpose,
          };
        },
      ),
    );
    return { id: data.id, scope: data.scope, startUrl: data.start_url, icons };
  });
  const { icons, ...identity } = assets;
  assert.deepEqual(identity, { id: "./", scope: "./", startUrl: "./" });
  assert.equal(
    icons.find(({ file }) => file === "blacture-reader-full-32.png")?.size,
    32,
  );
  assert.equal(
    icons.find(({ file }) => file === "blacture-reader-full-192.png")?.size,
    192,
  );
  assert.equal(
    icons.find(({ file }) => file === "blacture-reader-full-512.png")?.size,
    512,
  );
  assert.ok(
    icons
      .filter(({ purpose }) => purpose !== "maskable")
      .every(({ fill }) => fill >= 0.96),
  );
  const maskable = icons.find(
    ({ file }) => file === "blacture-reader-maskable-512.png",
  );
  assert.equal(maskable?.size, 512);
  assert.ok(maskable?.purpose?.split(/\s/u).includes("maskable"));
});
