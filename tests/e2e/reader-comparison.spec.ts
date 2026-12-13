import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";
import { currentOutlineSection } from "./reader-actions.ts";

const title = "Carnet synthétique des renvois B44";
const first = "Vallée des saules";
const second = "Passerelle des lucioles";
const third = "Crête de la lune";
const fourth = "Rocher des nuages";
const referenceToSecond = "Consulter la passerelle";
const referenceToThird = "Consulter la crête";

function paragraphs(chapter: string, count: number) {
  return Array.from(
    { length: count },
    (_, index) =>
      `${chapter} ${index + 1}. Les marcheurs observent les reflets du ciel dans la rivière avant de poursuivre leur chemin derrière les saules.`,
  );
}

const source = Buffer.from(
  [
    `# ${first} {#vallee}`,
    ...paragraphs("Repère de la vallée", 14),
    `[${referenceToSecond}](#passerelle)`,
    ...paragraphs("Suite de la vallée", 16),
    `# ${second} {#passerelle}`,
    ...paragraphs("Repère de la passerelle", 24),
    `[${referenceToThird}](#crete)`,
    ...paragraphs("Suite de la passerelle", 8),
    `# ${third} {#crete}`,
    ...paragraphs("Repère de la crête", 30),
    `# ${fourth} {#rocher}`,
    ...paragraphs("Repère du rocher", 30),
  ].join("\n\n"),
);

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

async function openBook(t: TestContext, width: number, offline = false) {
  const context = await browser.newContext({
    viewport: { width, height: 760 },
    hasTouch: width < 500,
    isMobile: width < 500,
  });
  t.after(() => context.close());
  await context.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.addInitScript(() => {
    localStorage.setItem("blacture-appearance-style", "mediblation");
    localStorage.setItem("blacture-appearance-mode", "night");
  });
  await page.goto(origin);
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: source,
  });
  const open = bookOpener(page, title);
  await open.waitFor();
  if (offline) {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
  }
  await open.click();
  await page
    .locator("#fragment-preview")
    .getByText(/Repère de la vallée 1\./u)
    .waitFor();
  return page;
}

function toolbar(page: Page) {
  return page.locator("#reader-toolbar");
}

function outlineToggle(page: Page) {
  return toolbar(page)
    .getByLabel("Sommaire", { exact: true })
    .and(page.locator(":visible"));
}

async function openOutline(page: Page) {
  const panel = page.locator("#reader-toc-panel");
  if ((await panel.getAttribute("open")) === null)
    await outlineToggle(page).click();
  return panel;
}

async function chooseSection(page: Page, name: string) {
  const panel = await openOutline(page);
  await panel
    .getByRole("button", { name: new RegExp(`^${name}(?: \\(|$)`, "u") })
    .click();
}

function history(page: Page) {
  return {
    back: toolbar(page).getByRole("button", {
      name: "Revenir dans l’historique",
    }),
    forward: toolbar(page).getByRole("button", {
      name: "Avancer dans l’historique",
    }),
  };
}

function comparison(page: Page) {
  const controls = toolbar(page);
  return {
    main: page.locator("#reader-column"),
    side: page.locator("#reader-comparison-secondary"),
    switcher: controls.locator("#reader-comparison-switch"),
    resume: controls.getByRole("button", {
      name: "Reprendre ici",
      exact: true,
    }),
  };
}

async function chooseLayout(page: Page, name: string, value: string) {
  const menu = page.locator("#reader-comparison-layout");
  if ((await menu.getAttribute("open")) === null)
    await menu
      .getByLabel("Disposition de comparaison", { exact: true })
      .click();
  await menu.getByRole("button", { name, exact: true }).click();
  const readerLayout =
    value === "normal"
      ? "#reader-layout:not([data-comparison-layout])"
      : `#reader-layout[data-comparison-layout="${value}"]`;
  await page.locator(readerLayout).waitFor();
  assert.equal(await menu.getAttribute("data-layout"), value);
}

function rightToolPositions(page: Page) {
  return toolbar(page)
    .locator(
      "#reader-settings > summary, #reader-bookmarks > summary, #reader-search > summary, #reader-skim",
    )
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const { x, y } = button.getBoundingClientRect();
        return { x, y };
      }),
    );
}

async function checkComparisonVeil(page: Page) {
  assert.equal(
    await page.locator("html").getAttribute("data-reading-text-veil"),
    "transparent",
  );
  const [main, consultation] = await page
    .locator(".reader-sheet, .reader-consultation-sheet")
    .evaluateAll((sheets) =>
      sheets.map((sheet) => ({
        background: getComputedStyle(sheet).backgroundColor,
        texture: getComputedStyle(sheet, "::before").backgroundImage,
      })),
    );
  assert.ok(main && consultation);
  assert.match(main.texture, /paper-soft\.webp/u);
  assert.deepEqual(consultation, main);
}

function scrollOffset(area: Locator) {
  return area.evaluate((node) => {
    const pane = node.closest("[data-reader-scroll-pane]");
    return pane ? pane.scrollTop : window.scrollY;
  });
}

function paneEmphasis(pane: Locator) {
  return pane.evaluate((node) => {
    const style = getComputedStyle(node);
    return [style.borderColor, style.outline, style.boxShadow];
  });
}

async function center(page: Page, anchor: Locator) {
  await anchor.evaluate((node) => node.scrollIntoView({ block: "center" }));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const bounds = await anchor.boundingBox();
  assert.ok(bounds && bounds.y > 0);
  return bounds.y;
}

async function waitForY(
  page: Page,
  name: string,
  expectedY: number,
  article = "fragment-preview",
) {
  await page.waitForFunction(
    ({ name, expectedY, article }) => {
      const links = document.getElementById(article)?.querySelectorAll("a");
      const link = [...(links ?? [])].find((node) => node.textContent === name);
      return (
        !!link && Math.abs(link.getBoundingClientRect().top - expectedY) < 3
      );
    },
    { name, expectedY, article },
  );
}

async function scrollInsidePassage(paragraph: Locator) {
  const viewed = await paragraph.evaluate((block) => {
    const pane = block.closest<HTMLElement>("[data-reader-scroll-pane]");
    const header = document.querySelector("#site-header");
    if (!pane || !header) throw new Error("Missing reading viewport");
    const top = Math.max(
      header.getBoundingClientRect().bottom,
      pane.getBoundingClientRect().top + pane.clientTop,
    );
    const bounds = block.getBoundingClientRect();
    const offset = Math.min(12, bounds.height / 2);
    pane.scrollTop += bounds.top + offset - top;
    return { top, offset, height: bounds.height };
  });
  assert.ok(viewed.offset > 0);
  return viewed;
}

async function expectAdoptedOffset(
  page: Page,
  text: string,
  before: { offset: number; height: number },
) {
  await page.waitForFunction(
    ({ text, before }) => {
      const paragraph = [
        ...document.querySelectorAll("#fragment-preview p"),
      ].find((candidate) => candidate.textContent?.startsWith(text));
      const header = document.getElementById("site-header");
      if (!paragraph || !header) return false;
      const after = paragraph.getBoundingClientRect();
      const expected =
        Math.abs(after.height - before.height) <= 1
          ? before.offset
          : (before.offset / before.height) * after.height;
      return (
        Math.abs(header.getBoundingClientRect().bottom - after.top - expected) <
        3
      );
    },
    { text, before },
  );
}

test("Chrome restores the exact source position while navigating only explicit jumps", async (t) => {
  const page = await openBook(t, 1120);
  const navigation = history(page);
  const primary = page.locator("#fragment-preview");
  const originLink = primary.getByRole("link", {
    name: referenceToSecond,
    exact: true,
  });
  const originY = await center(page, originLink);
  assert.ok(await navigation.back.isDisabled());
  assert.ok(await navigation.forward.isDisabled());

  await originLink.click();
  await currentOutlineSection(page, second).waitFor();
  const destinationLink = primary.getByRole("link", {
    name: referenceToThird,
    exact: true,
  });
  const destinationY = await center(page, destinationLink);
  await chooseSection(page, fourth);
  await currentOutlineSection(page, fourth).waitFor();

  await navigation.back.click();
  await currentOutlineSection(page, second).waitFor();
  await waitForY(page, referenceToThird, destinationY);
  await navigation.back.click();
  await currentOutlineSection(page, first).waitFor();
  await waitForY(page, referenceToSecond, originY);
  assert.ok(await navigation.back.isDisabled());

  await navigation.forward.click();
  await currentOutlineSection(page, second).waitFor();
  await waitForY(page, referenceToThird, destinationY);
  await navigation.forward.click();
  await currentOutlineSection(page, fourth).waitFor();
  assert.ok(await navigation.forward.isDisabled());
});

test("Chrome compares two passages within one tab and routes the outline to the active pane", async (t) => {
  const page = await openBook(t, 1120);
  const view = comparison(page);
  const bar = toolbar(page);
  for (const id of ["reader-settings", "reader-bookmarks", "reader-search"]) {
    await bar.locator(`#${id} > summary`).waitFor();
  }
  await bar.locator("#reader-skim").waitFor();
  const outline = page.locator("#reader-toc-panel");
  await page.locator("#reader-outline-toggle").waitFor();
  await outlineToggle(page).click();
  await outline.locator("#reader-toc").waitFor({ state: "hidden" });
  await outlineToggle(page).click();
  await outline.locator("#reader-toc").waitFor();

  const layout = page.locator("#reader-comparison-layout");
  assert.equal(await layout.getAttribute("data-layout"), "normal");
  await layout.locator(".reader-layout-chevron").waitFor();
  const toolPositions = await rightToolPositions(page);
  await chooseLayout(page, "Côte à côte", "side");
  await view.side.waitFor();
  assert.deepEqual(await rightToolPositions(page), toolPositions);
  const tabs = await bar
    .getByRole("group", { name: "Passages comparés" })
    .boundingBox();
  const disposition = await layout.boundingBox();
  assert.ok(tabs && disposition && tabs.x > disposition.x + disposition.width);
  await checkComparisonVeil(page);
  const mainBounds = await view.main.boundingBox();
  const sideBounds = await view.side.boundingBox();
  assert.ok(mainBounds && sideBounds && mainBounds.x < sideBounds.x);
  assert.equal(
    await page
      .locator("#reading-tab-list .reading-tab:not(.reading-tab-library)")
      .count(),
    1,
  );
  const textSettings = bar.locator("#reader-settings > summary");
  await textSettings.click();
  await page.locator("#reader-font-size").press("End");
  await page.waitForFunction(() => {
    const articles = document.querySelectorAll(
      "#fragment-preview, #reader-comparison-content",
    );
    return (
      articles.length === 2 &&
      [...articles].every(
        (article) => getComputedStyle(article).fontSize === "30px",
      )
    );
  });
  await textSettings.click();
  await view.side
    .locator("article")
    .getByText(/Repère de la vallée 1\./u)
    .click();
  await view.side
    .and(page.locator('[data-comparison-active="true"]'))
    .waitFor();
  await chooseSection(page, second);
  await currentOutlineSection(page, second).waitFor();

  await view.main
    .locator("#fragment-preview")
    .getByText(/Repère de la vallée 1\./u)
    .click();
  await view.main
    .and(page.locator('[data-comparison-active="true"]'))
    .waitFor();
  await currentOutlineSection(page, first).waitFor();
  const idleEmphasis = await paneEmphasis(view.side);
  const primaryBefore = await scrollOffset(view.main);
  const secondaryBefore = await scrollOffset(view.side);
  await view.side.hover();
  await page.mouse.wheel(0, 170);
  await page.waitForFunction((previous) => {
    return (
      (document.querySelector<HTMLElement>("#reader-comparison-secondary")
        ?.scrollTop ?? 0) > previous
    );
  }, secondaryBefore);
  assert.equal(await scrollOffset(view.main), primaryBefore);
  await view.side
    .and(page.locator('[data-comparison-active="true"]'))
    .waitFor();
  assert.notDeepEqual(await paneEmphasis(view.side), idleEmphasis);
  await currentOutlineSection(page, second).waitFor();

  const secondaryLink = view.side.getByRole("link", {
    name: referenceToThird,
    exact: true,
  });
  const secondaryY = await center(page, secondaryLink);
  await secondaryLink.click();
  await currentOutlineSection(page, third).waitFor();
  await history(page).back.click();
  await currentOutlineSection(page, second).waitFor();
  await waitForY(
    page,
    referenceToThird,
    secondaryY,
    "reader-comparison-content",
  );
  assert.equal(await scrollOffset(view.main), primaryBefore);

  await page
    .getByRole("button", { name: `Fermer l’onglet ${title}`, exact: true })
    .click();
  await bookOpener(page, title).click();
  await openOutline(page);
  await currentOutlineSection(page, first).waitFor();
});

test("Chrome changes comparison layouts offline at mobile width and adopts the chosen reading position", async (t) => {
  const page = await openBook(t, 390, true);
  const view = comparison(page);
  const bar = toolbar(page);
  await outlineToggle(page).waitFor();
  await bar.locator("#reader-settings > summary").waitFor();
  await bar.locator("#reader-bookmarks > summary").waitFor();
  await bar.locator("#reader-search > summary").waitFor();
  await bar.locator("#reader-skim").waitFor();
  const readingUrl = page.url();

  const toolPositions = await rightToolPositions(page);
  await chooseLayout(page, "Haut / bas", "stack");
  assert.deepEqual(await rightToolPositions(page), toolPositions);
  await checkComparisonVeil(page);
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth + 1,
    ),
  );
  const mainBounds = await view.main.boundingBox();
  const sideBounds = await view.side.boundingBox();
  assert.ok(mainBounds && sideBounds && mainBounds.y < sideBounds.y);
  await view.side
    .locator("article")
    .getByText(/Repère de la vallée 1\./u)
    .tap();
  await chooseSection(page, second);
  await view.side
    .locator("article")
    .getByRole("heading", { name: second, exact: true })
    .waitFor();
  assert.equal(page.url(), readingUrl);

  await chooseLayout(page, "Bascule", "single");
  await view.main.waitFor({ state: "hidden" });
  await view.switcher.tap();
  await view.main.waitFor();
  await view.side.waitFor({ state: "hidden" });
  await view.switcher.tap();
  await view.side.waitFor();
  await bar.locator("#reader-search > summary").tap();
  await page.locator("#reader-search-query").waitFor();
  await view.main.waitFor();
  await view.side.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Fermer la recherche" }).tap();
  await view.switcher.tap();
  await view.side
    .locator("article")
    .getByRole("heading", { name: second, exact: true })
    .waitFor();
  const passageMarker = "Repère de la passerelle 13.";
  const marker = view.side.locator("article p").filter({
    hasText: new RegExp(`^${passageMarker.replace(".", "\\.")}`, "u"),
  });
  const viewed = await scrollInsidePassage(marker);
  await page.waitForFunction(
    ({ text, viewed }) =>
      [...document.querySelectorAll("#reader-comparison-content p")].some(
        (node) =>
          node.textContent?.startsWith(text) &&
          Math.abs(
            node.getBoundingClientRect().top - viewed.top + viewed.offset,
          ) < 3,
      ),
    { text: passageMarker, viewed },
  );
  const promotion = await view.resume.boundingBox();
  assert.ok(
    promotion &&
      promotion.y >= 0 &&
      promotion.y + promotion.height <= page.viewportSize()!.height,
    "Reprendre ici stays visible while reading the middle of the consultation",
  );
  await view.resume.tap();
  await view.side.waitFor({ state: "hidden" });
  await expectAdoptedOffset(page, passageMarker, viewed);
  await openOutline(page);
  await currentOutlineSection(page, second).waitFor();
  assert.notEqual(page.url(), readingUrl);
});
