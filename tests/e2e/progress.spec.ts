import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from "playwright-core";
import { preview, type PreviewServer } from "vite";
import {
  bookActions,
  bookOpener,
  catalogueBook,
  chooseBookAction,
  chooseImport,
  recentBook,
} from "./library-actions.ts";
import {
  expectSectionProgress,
  markSectionRead,
  openOutline,
  sectionCheck,
} from "./reader-actions.ts";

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
  origin = `http://127.0.0.1:${address.port}/`;
  browser = await chromium.launch({ channel: "chrome" });
});

after(async () => {
  await browser?.close();
  await server?.close();
});

function reading(page: Page) {
  return page.getByRole("article", { name: "Contenu de l’ouvrage" });
}

async function importBook(page: Page, title: string, source: string) {
  page.setDefaultTimeout(10_000);
  await page.clock.install({ time: new Date("2026-01-01T08:00:00Z") });
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(source),
  });
  await catalogueBook(page, title).waitFor();
}

async function centerPassage(page: Page, text: string, fraction = 0.5) {
  const paragraph = reading(page).getByText(text, { exact: true });
  await paragraph.waitFor();
  // Preserve native layout and scrolling while letting even the first block reach the center.
  await paragraph.evaluate((element, position) => {
    const article = element.closest<HTMLElement>("article");
    if (!article) throw new Error("Reader article missing");
    article.style.paddingBlock = "60vh";
    element.scrollIntoView({ block: "center" });
    const toolbar = document.querySelector(".reader-toolbar");
    const occupied = Math.max(0, toolbar?.getBoundingClientRect().bottom ?? 0);
    const passage = element.getBoundingClientRect();
    window.scrollBy(
      0,
      passage.top +
        passage.height * position -
        (occupied + window.innerHeight) / 2,
    );
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }, fraction);
}

async function openChapterSeven(page: Page) {
  const outline = await openOutline(page);
  const group = outline.getByLabel(
    "Sous-sections de Ensemble des chapitres 1 à 29",
    { exact: true },
  );
  if ((await group.locator("xpath=..").getAttribute("open")) === null)
    await group.click();
  await outline.getByRole("button", { name: /^Chapitre 7\b/u }).click();
}

async function outlineProgress(outline: Locator, title: string, state: string) {
  const navigation = outline.getByRole("button", { name: title, exact: true });
  const entry = navigation.locator("..");
  await entry
    .locator(`.outline-progress-mark[data-status="${state}"]`)
    .waitFor();
  return navigation.evaluate((button) => {
    const marker = button.parentElement!.querySelector<HTMLElement>(
      ".outline-progress-mark",
    )!;
    const markerStyle = getComputedStyle(marker);
    const suffix = button.querySelector<HTMLElement>(
      ".outline-progress-percent",
    )!;
    const description = document.getElementById(
      button.getAttribute("aria-describedby")!,
    );
    return {
      border: markerStyle.borderRadius,
      fill: markerStyle.backgroundColor,
      gradient: markerStyle.backgroundImage,
      suffix: suffix.hidden ? "" : suffix.textContent!.trim(),
      description: description?.textContent,
      descriptionVisible: Boolean(description?.getClientRects().length),
    };
  });
}

async function setPresence(page: Page, present: boolean) {
  await page.evaluate((active) => {
    // Chromium headless keeps tabs visible and focused; exercise the browser lifecycle events with a fixture.
    if (active) {
      for (const name of ["hidden", "visibilityState", "hasFocus"])
        Reflect.deleteProperty(document, name);
    } else {
      Object.defineProperties(document, {
        hidden: { configurable: true, value: true },
        visibilityState: { configurable: true, value: "hidden" },
        hasFocus: { configurable: true, value: () => false },
      });
    }
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event(active ? "focus" : "blur"));
  }, present);
}

async function expectCurrentEntryVisible(page: Page, title: string) {
  await page.waitForFunction((expected) => {
    const outline = document.querySelector("#reader-toc")!;
    const current = outline.querySelector(".outline-navigation[aria-current]");
    const title =
      current?.querySelector(".outline-title")?.firstChild?.textContent;
    if (!current || title !== expected || !outline.scrollTop) return false;
    const viewport = outline.getBoundingClientRect();
    const entry = current.getBoundingClientRect();
    return entry.top >= viewport.top && entry.bottom <= viewport.bottom + 1;
  }, title);
}

test("Chrome reveals the current outline entry and persists checkbox changes without navigating", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 680 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Récit de vingt-cinq chapitres";
  const chapters = Array.from(
    { length: 25 },
    (_, index) =>
      `# Chapitre ${index + 1}\n\nTexte du chapitre numéro ${index + 1}.`,
  );
  await importBook(page, title, chapters.join("\n\n"));
  const entry = catalogueBook(page, title);
  await entry.click();
  await reading(page).getByText("Texte du chapitre numéro 1.").waitFor();
  const outline = await openOutline(page);
  const summary = outline.locator(":scope > summary");
  await outline
    .getByRole("button", { name: "Chapitre 25", exact: true })
    .click();
  await reading(page).getByText("Texte du chapitre numéro 25.").waitFor();
  await summary.click();
  await expectCurrentEntryVisible(page, "Chapitre 25");

  await outline.locator("#reader-toc").evaluate((nav) => {
    nav.scrollTop = 0;
  });
  await summary.click();
  const position = await page.evaluate(() => ({
    url: location.href,
    y: scrollY,
  }));
  await summary.click();
  await expectCurrentEntryVisible(page, "Chapitre 25");
  assert.equal(await page.evaluate(() => scrollY), position.y);

  const checkbox = outline.getByRole("checkbox", {
    name: "Lecture de Chapitre 24",
  });
  const bounds = await checkbox.boundingBox();
  assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44);
  await checkbox.tap();
  await outline
    .getByRole("checkbox", { name: "Lecture de Chapitre 24", checked: true })
    .waitFor();
  assert.equal(page.url(), position.url);
  assert.notEqual(await outline.getAttribute("open"), null);

  await context.setOffline(true);
  await page.reload();
  await reading(page).getByText("Texte du chapitre numéro 25.").waitFor();
  await openOutline(page);
  await outline
    .getByRole("checkbox", { name: "Lecture de Chapitre 24", checked: true })
    .waitFor();
  await checkbox.focus();
  await page.keyboard.press("Space");
  await outline
    .getByRole("checkbox", { name: "Lecture de Chapitre 24", checked: false })
    .waitFor();
  assert.equal(page.url(), position.url);
});

test("Chrome separates the last consultation in chapter 7 from the first unread block in 30", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 900, height: 760 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Ouvrage synthétique en trente chapitres";
  const first = "Premier passage déjà lu du chapitre 30.";
  const unread = "Deuxième passage encore à lire du chapitre 30.";
  const chapterSeven = "Passage consulté au chapitre 7.";
  const firstChapters = Array.from({ length: 29 }, (_, index) => {
    const n = index + 1;
    return `## Chapitre ${n}\n\nPassage consulté au chapitre ${n}.`;
  });
  const source = [
    "# Ensemble des chapitres 1 à 29",
    ...firstChapters,
    "# Chapitre 30",
    first,
    unread,
    "Troisième passage du chapitre 30.",
  ].join("\n\n");

  await importBook(page, title, source);
  await bookOpener(page, title).click();
  await reading(page)
    .getByRole("heading", { name: "Ensemble des chapitres 1 à 29" })
    .waitFor();
  await markSectionRead(page, "Ensemble des chapitres 1 à 29");

  const outline = await openOutline(page);
  await outline.getByRole("button", { name: /^Chapitre 30\b/u }).click();
  await centerPassage(page, first);
  await page.clock.runFor(9_600);
  await expectSectionProgress(page, "Chapitre 30", /en cours/iu);

  await openChapterSeven(page);
  await centerPassage(page, chapterSeven);
  await page.clock.runFor(1_200);
  await expectSectionProgress(page, "Chapitre 7", /terminé/iu);
  const back = page.getByRole("button", { name: "Retour à la bibliothèque" });
  await back.click();

  const actions = recentBook(page, title);
  await bookOpener(page, title).click();
  await reading(page).getByText(chapterSeven, { exact: true }).waitFor();
  await back.click();
  await actions
    .getByRole("button", { name: "Continuer ma progression" })
    .click();
  await reading(page).getByText(unread, { exact: true }).waitFor();
  await page.waitForFunction(
    (text) => document.activeElement?.textContent === text,
    unread,
  );

  await openChapterSeven(page);
  await reading(page).getByText(chapterSeven, { exact: true }).waitFor();
  await sectionCheck(page, "Chapitre 7").click();
  await expectSectionProgress(page, "Chapitre 7", /non commencé/iu);
  const [unstarted, partial, complete] = await Promise.all([
    outlineProgress(outline, "Chapitre 7", "unstarted"),
    outlineProgress(outline, "Chapitre 30", "partial"),
    outlineProgress(outline, "Chapitre 6", "complete"),
  ]);
  assert.equal(unstarted.fill, "rgba(0, 0, 0, 0)");
  assert.equal(unstarted.gradient, "none");
  assert.match(partial.gradient, /linear-gradient\(.+ 50%, .+ 50%\)/u);
  assert.notEqual(complete.fill, unstarted.fill);
  assert.equal(complete.gradient, "none");
  assert.ok(
    [unstarted, partial, complete].every(
      ({ border, descriptionVisible }) =>
        border === "50%" && !descriptionVisible,
    ),
  );
  assert.equal(unstarted.suffix, "");
  assert.match(partial.suffix, /^\(\d+ %\)$/u);
  assert.equal(complete.suffix, "");
  assert.equal(unstarted.description, "Non commencé");
  assert.match(partial.description ?? "", /^En cours · \d+ %$/u);
  assert.equal(complete.description, "Terminé");
  await back.click();
  await actions
    .getByRole("button", { name: "Continuer ma progression" })
    .click();
  await reading(page).getByText(chapterSeven, { exact: true }).waitFor();
  await centerPassage(page, chapterSeven);
  await page.clock.runFor(9_600);
  await expectSectionProgress(page, "Chapitre 7", /^Non commencé$/u);
  const automatic = outline.getByRole("button", {
    name: "Rétablir le suivi automatique de Chapitre 7",
    exact: true,
  });
  await automatic.click();
  await expectSectionProgress(page, "Chapitre 7", /^Terminé$/u);
  await automatic.waitFor({ state: "hidden" });
  assert.equal(
    await sectionCheck(page, "Chapitre 7").evaluate(
      (node) => node === document.activeElement,
    ),
    true,
  );
  await back.click();
  await actions
    .getByRole("button", { name: "Continuer ma progression" })
    .click();
  await page.waitForFunction(
    (text) => document.activeElement?.textContent === text,
    unread,
  );
});

test("Chrome accrues active dwell cumulatively and keeps a manual override across offline reopening", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique de la lanterne";
  const passage = "Le veilleur remarque une lanterne au milieu du jardin.";
  await importBook(page, title, `# Lanterne\n\n${passage}`);
  await bookOpener(page, title).click();
  await centerPassage(page, passage);
  const incomplete = /non commencé|en cours/iu;

  await page.clock.runFor(6_000);
  await expectSectionProgress(page, "Lanterne", incomplete);
  await setPresence(page, false);
  await page.clock.runFor(12_000);
  await expectSectionProgress(page, "Lanterne", incomplete);
  await setPresence(page, true);
  await page.clock.runFor(4_500);
  await expectSectionProgress(page, "Lanterne", /terminé/iu);

  const back = page.getByRole("button", { name: "Retour à la bibliothèque" });
  await back.click();
  const completedEntry = recentBook(page, title);
  await completedEntry.getByText(/terminé/iu).waitFor();
  const resume = completedEntry.getByRole("button", {
    name: "Continuer ma progression",
  });
  if (await resume.count()) assert.ok(await resume.isDisabled());
  await bookOpener(page, title).click();
  await reading(page).getByText(passage, { exact: true }).waitFor();

  await page.locator("#reader-settings > summary").click();
  await page.getByLabel("Taille du texte").press("End");
  await back.click();
  await chooseBookAction(page, title, "Marquer comme non lu");
  await completedEntry.getByText("Non commencé", { exact: true }).waitFor();
  await bookOpener(page, title).click();
  await expectSectionProgress(page, "Lanterne", /non commencé/iu);
  await centerPassage(page, passage);
  await page.clock.runFor(9_600);
  await expectSectionProgress(page, "Lanterne", /non commencé/iu);

  const route = page.url();
  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  reopened.setDefaultTimeout(10_000);
  await reopened.goto(route);
  await reopened.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  await reading(reopened).getByText(passage, { exact: true }).waitFor();
  await expectSectionProgress(reopened, "Lanterne", /non commencé/iu);
  assert.equal(await reopened.getByLabel("Taille du texte").inputValue(), "30");

  await reopened
    .getByRole("button", { name: "Retour à la bibliothèque" })
    .click();
  await chooseBookAction(reopened, title, "Revenir au suivi automatique");
  await recentBook(reopened, title)
    .getByText("Terminé", { exact: true })
    .waitFor();
  await bookOpener(reopened, title).click();
  await expectSectionProgress(reopened, "Lanterne", /terminé/iu);
});

test("Chrome keeps a tall passage incomplete after a scroll jump until all four bands were visible", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique du ciel";
  const passage = "Une lueur persiste derrière la longue ligne de nuages. "
    .repeat(230)
    .trim();
  await importBook(page, title, `# Horizon\n\n${passage}`);
  await bookOpener(page, title).click();
  const incomplete = /non commencé|en cours/iu;
  await expectSectionProgress(page, "Horizon", incomplete);

  await centerPassage(page, passage, 0.125);
  await page.clock.runFor(9_600);
  await expectSectionProgress(page, "Horizon", incomplete);

  await centerPassage(page, passage, 0.875);
  await page.clock.runFor(2_300);
  await expectSectionProgress(page, "Horizon", incomplete);

  await centerPassage(page, passage, 0.375);
  await page.clock.runFor(2_300);
  await expectSectionProgress(page, "Horizon", incomplete);

  await centerPassage(page, passage, 0.625);
  await page.clock.runFor(2_300);
  await expectSectionProgress(page, "Horizon", /terminé/iu);
});

test("Chrome marks a whole book from the library and keeps the latest passage through offline reopening", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 760 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet de la rivière hors ligne";
  const second = "Une rive différente s’ouvre au-delà du pont.";
  await importBook(
    page,
    title,
    `# Prairie\n\nL’herbe pousse au bord de l’eau.\n\n# Le pont\n\n${second}`,
  );
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);

  await chooseBookAction(page, title, "Marquer comme lu");
  await catalogueBook(page, title)
    .locator("xpath=ancestor::li[1]")
    .getByText("Terminé", { exact: true })
    .waitFor();
  assert.equal(await page.locator("#latest-reading").isVisible(), false);
  await bookOpener(page, title).click();
  assert.equal(await page.locator("#reader-progress").count(), 0);
  await expectSectionProgress(page, "Prairie", /terminé/iu);
  await expectSectionProgress(page, "Le pont", /terminé/iu);
  await (
    await openOutline(page)
  )
    .getByRole("button", { name: "Le pont", exact: true })
    .click();
  await reading(page).getByText(second, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Retour à la bibliothèque" }).click();
  const card = recentBook(page, title);
  await card.getByText("Terminé", { exact: true }).waitFor();
  await chooseBookAction(page, title, "Marquer comme non lu");
  await card.getByText("Non commencé", { exact: true }).waitFor();
  assert.equal(
    await bookActions(page, title).evaluate(
      (node) => node === document.activeElement,
    ),
    true,
  );

  await page.close();
  const reopened = await context.newPage();
  reopened.setDefaultTimeout(10_000);
  await reopened.goto(origin);
  await reopened.waitForFunction(
    () => !navigator.onLine && Boolean(navigator.serviceWorker.controller),
  );
  await recentBook(reopened, title)
    .getByText("Non commencé", { exact: true })
    .waitFor();
  await bookOpener(reopened, title).click();
  await reading(reopened).getByText(second, { exact: true }).waitFor();
  await expectSectionProgress(reopened, "Prairie", /non commencé/iu);
  await expectSectionProgress(reopened, "Le pont", /non commencé/iu);
  await reopened
    .getByRole("button", { name: "Retour à la bibliothèque" })
    .click();
  await recentBook(reopened, title)
    .getByRole("button", { name: title, exact: true })
    .click();
  await reading(reopened)
    .getByText("L’herbe pousse au bord de l’eau.", { exact: true })
    .waitFor();
  await reopened
    .locator('#reader-toc [aria-current="location"]')
    .getByText("Prairie", { exact: true })
    .waitFor();
});
