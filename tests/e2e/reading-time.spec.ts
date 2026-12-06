import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";
import {
  expectSectionProgress,
  markSectionRead,
  openOutline,
  sectionCheck,
} from "./reader-actions.ts";

const title = "Carnet synthétique de randonnée";
const chapter = "Le vallon";
const firstSection = "Le clos des tilleuls";
const secondSection = "La passerelle des randonneurs";
const shortSection = "Dernière halte";
const emptySection = "Rubrique sans texte";
const paragraph = "bois ".repeat(1_000).trim();
const source = [
  `# ${chapter}`,
  `## ${firstSection}`,
  paragraph,
  `## ${secondSection}`,
  paragraph,
  `# ${shortSection}`,
  "Une courte halte au bord du chemin.",
  `# ${emptySection}`,
].join("\n\n");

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

function sectionLink(page: Page, name: string) {
  return page.locator("#reader-toc").getByRole("button", { name, exact: true });
}

async function expectVisibleLabel(link: Locator, text: RegExp) {
  await link.locator(".outline-title").filter({ hasText: text }).waitFor();
}

async function openChapter(page: Page, outline: Locator) {
  if (await sectionLink(page, firstSection).isVisible()) return;
  await outline
    .getByRole("button", { name: `Sous-sections de ${chapter}`, exact: true })
    .tap();
}

async function checkFitsViewport(page: Page) {
  assert.ok(
    await page.evaluate(() => {
      const outline = document.getElementById("reader-toc")!;
      return (
        document.documentElement.scrollWidth <= innerWidth &&
        outline.scrollWidth <= outline.clientWidth
      );
    }),
    "The outline and its reading times fit without horizontal scrolling",
  );
}

test("Chrome shows remaining reading time in a narrow outline and keeps it through filtering and offline reopening", async (t) => {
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
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(source),
  });
  await bookOpener(page, title).tap();
  await page.getByRole("article", { name: "Contenu de l’ouvrage" }).waitFor();

  const outline = await openOutline(page);
  await expectVisibleLabel(sectionLink(page, chapter), /~17 min/u);
  await expectVisibleLabel(sectionLink(page, shortSection), /<1min/u);
  await expectVisibleLabel(
    sectionLink(page, emptySection),
    /^Rubrique sans texte$/u,
  );
  await checkFitsViewport(page);

  await openChapter(page, outline);
  await markSectionRead(page, firstSection);
  await expectVisibleLabel(
    sectionLink(page, firstSection),
    /^Le clos des tilleuls$/u,
  );
  const halfRead = /\(50 % · ~8 min\)/u;
  await expectVisibleLabel(sectionLink(page, chapter), halfRead);
  const description = await sectionLink(page, chapter).evaluate((link) =>
    link
      .getAttribute("aria-describedby")
      ?.split(/\s+/u)
      .map((id) => document.getElementById(id)?.textContent)
      .join(" "),
  );
  assert.match(description ?? "", /8\s*min/iu);
  await checkFitsViewport(page);

  await outline.getByRole("button", { name: "Filtrer le sommaire" }).tap();
  await outline
    .getByRole("searchbox", { name: "Filtrer les titres" })
    .fill(firstSection);
  await sectionLink(page, secondSection).waitFor({ state: "hidden" });
  await expectVisibleLabel(sectionLink(page, chapter), halfRead);

  const route = page.url();
  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  reopened.setDefaultTimeout(7_500);
  await reopened.goto(route);
  await reopened.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  const reopenedOutline = await openOutline(reopened);
  await expectVisibleLabel(sectionLink(reopened, chapter), halfRead);
  await openChapter(reopened, reopenedOutline);
  await sectionCheck(reopened, firstSection).tap();
  await expectSectionProgress(reopened, firstSection, /Non commencé/u);
  await expectVisibleLabel(sectionLink(reopened, chapter), /~17 min/u);
  await checkFitsViewport(reopened);
});
