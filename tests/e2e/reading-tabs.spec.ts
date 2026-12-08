import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";

const firstBook = "Carnet du ruisseau";
const secondBook = "Promenade côtière";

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

function tabs(page: Page) {
  return page.getByRole("navigation", { name: "Onglets de lecture" });
}

function tab(page: Page, name: string) {
  return tabs(page).getByRole("button", { name, exact: true });
}

function marker(page: Page, title: string) {
  return page.locator("#fragment-preview p").filter({
    hasText: `Repère de lecture de ${title}`,
  });
}

async function importBook(page: Page, title: string) {
  const paragraph = "La rivière suit le chemin de terre. ".repeat(110);
  const buffer = Buffer.from(
    `# Le chemin\n\n${paragraph}\n\nRepère de lecture de ${title}. ${paragraph}\n\n${paragraph}`,
  );
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer,
  });
  await bookOpener(page, title).waitFor();
}

async function waitForMarkerPosition(
  page: Page,
  title: string,
  offset: number,
) {
  await marker(page, title).waitFor();
  const anchor = await marker(page, title).elementHandle();
  assert.ok(anchor);
  try {
    await page.waitForFunction(
      ({ anchor, offset }) => {
        const header = document.querySelector("#site-header");
        if (!header || !anchor.isConnected) return false;
        const relativeTop =
          anchor.getBoundingClientRect().top -
          header.getBoundingClientRect().bottom;
        return Math.abs(relativeTop + offset) <= 3;
      },
      { anchor, offset },
    );
  } finally {
    await anchor.dispose();
  }
}

async function moveWithinParagraph(page: Page, title: string, offset: number) {
  await marker(page, title).evaluate((paragraph, offset) => {
    const header = document.querySelector("#site-header");
    if (!header) throw new Error("Missing reader header");
    window.scrollBy({
      top:
        paragraph.getBoundingClientRect().top -
        header.getBoundingClientRect().bottom +
        offset,
      behavior: "instant",
    });
  }, offset);
  await waitForMarkerPosition(page, title, offset);
}

async function readingHeaderHeight(page: Page) {
  const [navigation, toolbar, header] = await Promise.all([
    tabs(page).boundingBox(),
    page.locator("#reader-toolbar").boundingBox(),
    page.locator("#site-header").boundingBox(),
  ]);
  assert.ok(navigation && toolbar && header);
  assert.ok(navigation.y + navigation.height <= toolbar.y + 1);
  assert.ok(toolbar.y + toolbar.height <= header.y + header.height + 1);
  return header.height;
}

test("Chrome desktop: the tab bar starts at the same top edge in the library and reader", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1120, height: 640 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin);
  await importBook(page, firstBook);
  const bar = page.locator(".site-tab-bar");
  const library = await bar.boundingBox();
  await bookOpener(page, firstBook).click();
  await moveWithinParagraph(page, firstBook, 97);
  const reader = await bar.boundingBox();
  await tab(page, "Bibliothèque").click();
  await page.locator("#library").waitFor();
  const returned = await bar.boundingBox();
  assert.ok(library && reader && returned);
  assert.ok(
    [library, reader, returned].every(({ y }) => Math.abs(y) <= 1),
    `Tab bar top positions in px: ${JSON.stringify([library.y, reader.y, returned.y])}`,
  );
});

test("Chrome touch: the fixed library stays first, two books retain exact positions and the reading header stays stable", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(7_500);
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await tab(page, "Bibliothèque").waitFor();
  assert.equal(await tab(page, "Fermer l’onglet Bibliothèque").count(), 0);
  assert.equal(await tab(page, "Nouvel onglet").count(), 0);
  await importBook(page, firstBook);
  await importBook(page, secondBook);

  await bookOpener(page, firstBook).tap();
  await moveWithinParagraph(page, firstBook, 97);
  const headerWithOneBook = await readingHeaderHeight(page);
  await tab(page, "Bibliothèque").tap();
  await bookOpener(page, firstBook).tap();
  await waitForMarkerPosition(page, firstBook, 97);
  assert.equal(await tab(page, firstBook).count(), 1);
  await tab(page, "Bibliothèque").tap();
  await bookOpener(page, secondBook).tap();
  await moveWithinParagraph(page, secondBook, 153);
  assert.equal(await readingHeaderHeight(page), headerWithOneBook);
  assert.equal(
    await tabs(page)
      .getByRole("button")
      .first()
      .and(tab(page, "Bibliothèque"))
      .count(),
    1,
  );
  const [libraryBounds, tabsBounds] = await Promise.all([
    tab(page, "Bibliothèque").boundingBox(),
    tabs(page).boundingBox(),
  ]);
  assert.ok(libraryBounds && tabsBounds);
  assert.ok(libraryBounds.x >= tabsBounds.x - 1);
  assert.ok(
    libraryBounds.x + libraryBounds.width <=
      tabsBounds.x + tabsBounds.width + 1,
  );

  await tab(page, firstBook).tap();
  await waitForMarkerPosition(page, firstBook, 97);
  await tab(page, secondBook).tap();
  await waitForMarkerPosition(page, secondBook, 153);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );

  await tab(page, "Bibliothèque").tap();
  await tab(page, secondBook).tap();
  await waitForMarkerPosition(page, secondBook, 153);

  await context.setOffline(true);
  await page.close();
  const reopened = await context.newPage();
  reopened.setDefaultTimeout(7_500);
  await reopened.goto(origin);
  await tab(reopened, firstBook).tap();
  await waitForMarkerPosition(reopened, firstBook, 97);
  await tab(reopened, secondBook).tap();
  await waitForMarkerPosition(reopened, secondBook, 153);
  await tab(reopened, `Fermer l’onglet ${secondBook}`).tap();
  await waitForMarkerPosition(reopened, firstBook, 97);
  assert.equal(await tab(reopened, secondBook).count(), 0);
});
