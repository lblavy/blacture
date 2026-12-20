import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { Browser, Page } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { preview, type PreviewServer } from "vite";
import { parseReaderRoute } from "../../src/reader/route.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";
import { openOutline } from "./reader-actions.ts";

const title = "Carnet des sentiers B08";
const parent = "Première traversée";
const child = "Descente vers le moulin";
const section = "Le passage des canaux";
const note = "Le moulin a conservé sa roue d’origine.";
const text = "La lande s’ouvre au bout du sentier.";
const skipped = "Ce détour est indépendant de la première traversée.";
const source = `# [${parent}](#note-moulin)

## ${child}

### ${section}

${text} [Note du moulin](#note-moulin).

${paragraphs("Rive")}

# Détour par la prairie

${skipped}

# Notes du carnet

<p id="note-moulin">${note}</p>
`;

let server: PreviewServer;
let browser: Browser;
let origin: string;

before(async () => {
  server = await preview({
    build: {
      outDir:
        process.env.BLACTURE_TEST_BUILD_DIR ??
        process.env.BLACTURE_E2E_OUT_DIR ??
        "dist",
    },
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

async function watchFragmentReads(page: Page) {
  await page.evaluate(() => {
    const originalGet = IDBObjectStore.prototype.get;
    document.documentElement.dataset.fragmentReads = "0";
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === "fragments") {
        const root = document.documentElement;
        root.dataset.fragmentReads = String(
          Number(root.dataset.fragmentReads) + 1,
        );
      }
      return originalGet.call(this, key);
    };
  });
}

async function openFixture(page: Page, markdown: string) {
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(markdown),
  });
  const entry = page.locator("#catalog").getByRole("button", {
    name: title,
    exact: true,
  });
  await entry.waitFor();
  await watchFragmentReads(page);
  await entry.click();
}

async function offlinePage(t: TestContext) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  return page;
}

function articleOn(page: Page) {
  return page.getByRole("article", { name: "Contenu de l’ouvrage" });
}

test("Chrome groups consecutive titles with their text offline and returns to the right call from a neighboring passage", async (t) => {
  const page = await offlinePage(t);
  await openFixture(page, source);

  const article = articleOn(page);
  const lead = article.getByRole("heading", { name: parent, exact: true });
  const secondary = article.getByRole("heading", { name: child, exact: true });
  const passage = article.getByRole("heading", { name: section, exact: true });
  const call = article.getByRole("link", { name: "Note du moulin" });
  await lead.waitFor();
  await secondary.waitFor();
  await passage.waitFor();
  await article.getByText(text, { exact: false }).waitFor();
  assert.equal(await article.getByText(skipped, { exact: true }).count(), 0);
  assert.equal(await article.getByText(note, { exact: true }).count(), 0);
  assert.equal(
    await page.locator("html").getAttribute("data-fragment-reads"),
    "3",
  );
  assert.doesNotMatch(
    (await page.locator("#reader-status").textContent()) ?? "",
    /fragment\s+\d+\s+sur/iu,
  );

  await lead.getByRole("link", { name: parent }).waitFor();
  await call.tap();
  await article.getByText(note, { exact: true }).waitFor();
  await page.waitForFunction(
    () =>
      document.activeElement?.textContent ===
      "Le moulin a conservé sa roue d’origine.",
  );
  const backToPassage = page.getByRole("button", { name: "Retour au passage" });
  const toolbar = page.locator("#reader-toolbar");
  // The navigation history and comparison controls added in B44 allow two compact rows.
  assert.ok((await toolbar.boundingBox())!.height <= 96);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    true,
  );

  await page.setViewportSize({ width: 320, height: 844 });
  // Keep the full set of reader controls within two rows at 320 pixels as well.
  assert.ok((await toolbar.boundingBox())!.height <= 96);
  const readingMenus = toolbar.locator(":scope > details > summary");
  assert.deepEqual(
    await readingMenus.evaluateAll((nodes) =>
      nodes.map((node) => [
        node.getAttribute("aria-label") ?? node.textContent?.trim(),
        node.getAttribute("data-reader-icon") ??
          (node.querySelector("svg")
            ? "svg"
            : getComputedStyle(node, "::before").clipPath.split("(")[0]),
      ]),
    ),
    [
      ["Sommaire", "☰"],
      ["Disposition de comparaison", "svg"],
      ["Réglages", "Aa"],
      ["Signets", "polygon"],
      ["Rechercher dans l’ouvrage", "svg"],
    ],
  );
  for (const control of [
    page.locator("#reading-library-tab"),
    backToPassage,
    toolbar.getByRole("button", { name: "Revenir dans l’historique" }),
    toolbar.getByRole("button", { name: "Avancer dans l’historique" }),
    toolbar.getByRole("button", { name: "Feuilleter" }),
    ...(await readingMenus.all()),
  ]) {
    const bounds = (await control.boundingBox())!;
    assert.ok(bounds.width >= 44 && bounds.height >= 44);
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
  }
  await backToPassage.tap();
  await call.waitFor();
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Note du moulin",
  );
});

function paragraphs(label: string) {
  return Array.from(
    { length: 32 },
    (_, index) =>
      `${label} ${index + 1}. Le guide décrit le paysage et les chemins entre la vallée et le bois.`,
  ).join("\n\n");
}

test("Chrome loads the next chapter on approaching the visible end of a long chapter offline", async (t) => {
  const page = await offlinePage(t);
  await openFixture(
    page,
    `# Vers la vallée\n\n${paragraphs("Descente")}\n\n# À travers le bois\n\n${paragraphs("Forêt")}\n\n# Retour par la gare\n\nL’étape du retour est encore invisible.`,
  );

  const article = articleOn(page);
  const next = article.getByRole("heading", { name: "À travers le bois" });
  const later = article.getByRole("heading", { name: "Retour par la gare" });
  await article.getByRole("heading", { name: "Vers la vallée" }).waitFor();
  assert.equal(await next.count(), 0);
  assert.equal(
    await page.locator("html").getAttribute("data-fragment-reads"),
    "1",
  );

  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await next.waitFor();
  assert.equal(await later.count(), 0);
  assert.equal(
    await page.locator("html").getAttribute("data-fragment-reads"),
    "2",
  );
  await next.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await page.waitForFunction(() => {
    const heading = [...document.querySelectorAll("#fragment-preview h1")].find(
      (element) => element.textContent === "À travers le bois",
    );
    return Boolean(
      heading &&
      heading.getBoundingClientRect().top >= 0 &&
      heading.getBoundingClientRect().top < innerHeight,
    );
  });
});

async function scrollUntilMounted(page: Page, heading: string, delta: number) {
  const found = articleOn(page).getByRole("heading", {
    name: heading,
    exact: true,
  });
  await page.mouse.move(160, 180);
  for (let turn = 0; turn < 20 && (await found.count()) === 0; turn++) {
    const position = await page.evaluate(
      () =>
        [
          scrollY,
          document.querySelector<HTMLElement>(
            "#fragment-preview > [data-reader-fragment]",
          )?.dataset.readerFragment,
        ] as const,
    );
    await page.mouse.wheel(0, delta);
    await page.waitForFunction(
      ([y, fragment]) =>
        scrollY !== y ||
        document.querySelector<HTMLElement>(
          "#fragment-preview > [data-reader-fragment]",
        )?.dataset.readerFragment !== fragment,
      position,
    );
  }
  await found.waitFor();
  assert.ok(
    (await articleOn(page)
      .locator(":scope > [data-reader-fragment]")
      .count()) <= 5,
  );
  return found;
}

test("Chrome crosses a short grouping notice and continues through nested short rubrics in both directions", async (t) => {
  const page = await offlinePage(t);
  const group = "Série de traductions";
  const start = "Traduction 1";
  const late = "Traduction 8";
  const parts = Array.from({ length: 10 }, (_, index) => {
    const level = index % 3 === 0 ? "##" : "###";
    return `${level} Traduction ${index + 1}\n\nUne notice pour cette version.`;
  });
  parts[8] += `\n\n${paragraphs("Avant-dernière traduction")}`;
  await openFixture(
    page,
    `# ${group}\n\nNotice du recueil.\n\n${parts.join("\n\n")}`,
  );

  const article = articleOn(page);
  const beginning = article.getByRole("heading", { name: group, exact: true });
  await beginning.waitFor();
  await article.getByRole("heading", { name: start, exact: true }).waitFor();
  assert.equal(
    await article.getByRole("heading", { name: late, exact: true }).count(),
    0,
  );
  await scrollUntilMounted(page, late, 155);
  await scrollUntilMounted(page, "Traduction 9", 100);
  const later = article.getByRole("heading", { name: late, exact: true });
  assert.equal(await beginning.count(), 0);

  const targetFragment = await later.evaluate((heading) => {
    const wrapper = heading.closest<HTMLElement>("[data-reader-fragment]")!;
    const { top, height } = wrapper.getBoundingClientRect();
    const toolbar = document.querySelector("#site-header")!;
    const header = toolbar.getBoundingClientRect().bottom;
    const line = (header + innerHeight) / 2;
    window.scrollBy(0, top + height / 2 - line);
    return wrapper.dataset.readerFragment!;
  });
  const targetBounds = await later.evaluate((heading) => {
    const wrapper = heading.closest("[data-reader-fragment]")!;
    const { top, bottom } = wrapper.getBoundingClientRect();
    const header = document
      .querySelector("#site-header")!
      .getBoundingClientRect().bottom;
    return {
      top,
      bottom,
      line: (header + innerHeight) / 2,
    };
  });
  assert.ok(
    targetBounds.top <= targetBounds.line &&
      targetBounds.bottom > targetBounds.line,
    `La ligne de lecture doit traverser ${late} (${JSON.stringify(targetBounds)})`,
  );
  await page.waitForFunction(
    (fragment) =>
      new URLSearchParams(location.hash.split("?")[1]).get("fragment") ===
      fragment,
    targetFragment,
  );
  const outline = await openOutline(page);
  await outline
    .getByRole("button", { name: late })
    .and(outline.locator('[aria-current="location"]'))
    .waitFor();
  const saved = parseReaderRoute(new URL(page.url()).hash)?.fragment;
  assert.ok(saved);
  await page.locator("#reading-library-tab").click();
  await bookOpener(page, title).click();
  await later.waitFor();
  assert.equal(parseReaderRoute(new URL(page.url()).hash)?.fragment, saved);
  await scrollUntilMounted(page, group, -100);
});
