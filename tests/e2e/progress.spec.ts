import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { type Browser, type Locator, type Page } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { preview, type PreviewServer } from "vite";
import { continueReading, openBookmarks } from "./bookmark-actions.ts";
import {
  bookActions,
  bookOpener,
  catalogueBook,
  chooseBookAction,
  chooseImport,
  recentBook,
} from "./library-actions.ts";
import {
  currentOutlineSection,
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
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

function reading(page: Page) {
  return page.getByRole("article", { name: "Contenu de l’ouvrage" });
}

async function importBook(
  page: Page,
  title: string,
  source: string,
  { simulatedTime = true } = {},
) {
  page.setDefaultTimeout(10_000);
  if (simulatedTime)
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
    const header = document.querySelector("#site-header");
    const occupied = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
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
  if ((await group.getAttribute("aria-expanded")) === "false")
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

async function answerConfirmation(
  page: Page,
  action: () => Promise<void>,
  accept = true,
) {
  const response = page.waitForEvent("dialog").then(async (dialog) => {
    const type = dialog.type();
    const message = dialog.message();
    if (accept) await dialog.accept();
    else await dialog.dismiss();
    return { type, message };
  });
  const [dialog] = await Promise.all([response, action()]);
  assert.equal(dialog.type, "confirm");
  return dialog.message;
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

test("Chrome credits text, an image and an editorial table while keeping jumped content unread", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 760 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Anthologie synthétique";
  const tableSection = "Table des auteurs";
  const imageSection = "Illustration d’ouverture";
  const imageName = "Carte fictive du jardin";
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGPQja9FQ89O9KAhhlFFAIjAnJFx1hCGAAAAAElFTkSuQmCC";
  const following = "Repères éditoriaux";
  const skipped = "Correspondance";
  const skippedText = "Cette lettre fictive reste à découvrir.";
  const destination = "Remerciements";
  const authors = Array.from(
    { length: 38 },
    (_, index) => `| Auteur ${index + 1} | Une notice sur ses travaux. |`,
  );
  const editorialNotes = Array.from(
    { length: 40 },
    (_, index) => `Repère ${index + 1}. Cette note présente une édition.`,
  );
  const closingNotes = Array.from(
    { length: 40 },
    (_, index) => `Remerciement ${index + 1} de l’éditeur fictif.`,
  );
  await importBook(
    page,
    title,
    [
      [
        `# ${tableSection}`,
        "",
        "| Nom | Présentation |",
        "| --- | --- |",
        ...authors,
      ].join("\n"),
      `# ${imageSection}`,
      `![${imageName}](data:image/png;base64,${png})`,
      `# ${following}`,
      ...editorialNotes,
      `# ${skipped}`,
      skippedText,
      `# ${destination}`,
      ...closingNotes,
    ].join("\n\n"),
    { simulatedTime: false },
  );
  await bookOpener(page, title).click();
  await reading(page).getByRole("table").waitFor();
  const outline = await openOutline(page);
  const followingEntry = currentOutlineSection(page, following);
  const point = await reading(page).evaluate((article) => {
    const box = article.getBoundingClientRect();
    return { x: (box.left + box.right) / 2, y: window.innerHeight / 2 };
  });
  await page.mouse.move(point.x, point.y);

  // Use native compositor timing and revisit overlapping viewports without a dwell.
  for (
    let step = 0;
    step < 24 && (await followingEntry.count()) === 0;
    step++
  ) {
    const offset = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 150);
    await page.waitForFunction((prior) => scrollY > prior, offset);
    await delay(275);
  }
  await followingEntry.waitFor();
  await page.waitForFunction(
    (name) =>
      [...document.images].some(
        (image) =>
          image.alt === name && image.complete && image.naturalWidth > 0,
      ),
    imageName,
  );
  await expectSectionProgress(page, tableSection, /^Terminé$/u);
  await expectSectionProgress(page, imageSection, /^Terminé$/u);
  await expectSectionProgress(
    page,
    following,
    /^(?:Terminé$|En cours · [1-9]\d? %(?:\.|$))/u,
  );
  await expectSectionProgress(page, skipped, /^Non commencé(?:\.|$)/u);

  await outline.getByRole("button", { name: destination, exact: true }).click();
  await currentOutlineSection(page, destination).waitFor();
  await expectSectionProgress(page, skipped, /^Non commencé(?:\.|$)/u);

  // Mark the earlier sections explicitly to isolate the first gap for the resume check.
  for (const section of [tableSection, imageSection, following]) {
    if (
      (await sectionCheck(page, section).getAttribute("aria-checked")) !==
      "true"
    )
      await markSectionRead(page, section);
  }
  await continueReading(page);
  await page.waitForFunction(
    (text) => document.activeElement?.textContent === text,
    skippedText,
  );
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
  const back = page.locator("#reading-library-tab");
  await back.click();

  await bookOpener(page, title).click();
  await reading(page).getByText(chapterSeven, { exact: true }).waitFor();
  await continueReading(page);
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
  assert.equal(unstarted.suffix, "(<1min)");
  assert.match(partial.suffix, /^\(\d+ % · <1min\)$/u);
  assert.equal(complete.suffix, "");
  assert.equal(
    unstarted.description,
    "Non commencé. Moins d’une minute de lecture restante.",
  );
  assert.match(
    partial.description ?? "",
    /^En cours · \d+ %\. Moins d’une minute de lecture restante\.$/u,
  );
  assert.equal(complete.description, "Terminé");
  await continueReading(page);
  await reading(page).getByText(chapterSeven, { exact: true }).waitFor();
  await centerPassage(page, chapterSeven);
  await page.clock.runFor(9_600);
  await expectSectionProgress(page, "Chapitre 7", /^Terminé$/u);
  await continueReading(page);
  await page.waitForFunction(
    (text) => document.activeElement?.textContent === text,
    unread,
  );
});

test("Chrome shows remaining reading time beside catalogue progress and keeps it offline", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique du verger";
  const firstChapter = "Le matin";
  const secondChapter = "Le soir";
  const otherTitle = "Carnet synthétique des étangs";
  await importBook(
    page,
    title,
    [
      `# ${firstChapter}`,
      "Chaque matin, une brise se lève au-dessus du verger. ".repeat(24).trim(),
      `# ${secondChapter}`,
      "Au soir, les derniers oiseaux regagnent les branches. "
        .repeat(24)
        .trim(),
      "# Annexe",
      "Le jardin se ferme à la tombée de la nuit.",
    ].join("\n\n"),
  );
  const library = page.locator("#reading-library-tab");
  const recent = recentBook(page, title);
  await bookOpener(page, title).click();
  await setPresence(page, false);
  await markSectionRead(page, firstChapter);
  await library.click();
  const initialProgress = recent.getByText(/^En cours · \d+ %/u);
  await initialProgress.waitFor();
  assert.match(
    await initialProgress.innerText(),
    /^En cours · \d+ % · ~2 min$/u,
  );

  await bookOpener(page, title).click();
  await markSectionRead(page, secondChapter);
  await library.click();
  const subMinute = /^En cours · \d+ % · <1min$/u;
  await recent.getByText(subMinute).waitFor();
  const currentLabel = await recent.getByText(subMinute).innerText();

  await chooseImport(page, {
    name: `${otherTitle}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from("# Les étangs\n\nLa pluie a rempli le premier bassin."),
  });
  await bookOpener(page, otherTitle).click();
  await reading(page)
    .getByText("La pluie a rempli le premier bassin.")
    .waitFor();
  await library.click();
  await recentBook(page, otherTitle).waitFor();
  const row = catalogueBook(page, title).locator("..");
  await row.getByText(currentLabel, { exact: true }).waitFor();

  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  await row.getByText(currentLabel, { exact: true }).waitFor();
  await chooseBookAction(page, title, "Marquer comme lu");
  await row.getByText("Terminé", { exact: true }).waitFor();
});

test("Chrome asks before resetting a complete branch and resumes tracking on reread", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 900, height: 760 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique des saisons";
  const branch = "Saisons du verger";
  const child = "Printemps";
  const grandchild = "Floraison";
  const other = "Annexe";
  const passage = "Les poiriers portent leurs premières fleurs.";
  await importBook(
    page,
    title,
    [
      `# ${branch}`,
      "Le paysage change au fil des saisons.",
      `## ${child}`,
      "Les jours rallongent.",
      `### ${grandchild}`,
      passage,
      `# ${other}`,
      "Un relevé complète le carnet.",
    ].join("\n\n"),
  );
  await bookOpener(page, title).click();
  await setPresence(page, false);
  await markSectionRead(page, branch);
  await markSectionRead(page, other);

  const outline = await openOutline(page);
  await outline.getByRole("button", { name: other, exact: true }).click();
  const originalUrl = page.url();
  const checkbox = sectionCheck(page, branch);
  await checkbox.focus();
  for (const confirm of [false, true]) {
    const message = await answerConfirmation(
      page,
      () => page.keyboard.press("Space"),
      confirm,
    );
    assert.match(message, /« Saisons du verger » et de 2 sous-sections/u);
    await expectSectionProgress(
      page,
      branch,
      confirm ? /^Non commencé(?:\.|$)/u : /^Terminé$/u,
    );
    await expectSectionProgress(page, other, /^Terminé$/u);
    assert.equal(page.url(), originalUrl);
    assert.equal(
      await checkbox.evaluate((node) => node === document.activeElement),
      true,
    );
  }

  for (const section of [branch, child]) {
    const disclosure = outline.getByRole("button", {
      name: `Sous-sections de ${section}`,
      exact: true,
    });
    if ((await disclosure.getAttribute("aria-expanded")) === "false")
      await disclosure.click();
  }
  await expectSectionProgress(page, child, /^Non commencé(?:\.|$)/u);
  await expectSectionProgress(page, grandchild, /^Non commencé(?:\.|$)/u);
  await outline.getByRole("button", { name: grandchild, exact: true }).click();
  await centerPassage(page, passage);
  await setPresence(page, true);
  await page.clock.runFor(9_600);
  await expectSectionProgress(page, grandchild, /^Terminé$/u);
  await expectSectionProgress(page, branch, /^En cours/u);
});

test("Chrome accrues active dwell cumulatively and keeps a reset across offline reopening", async (t) => {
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

  const back = page.locator("#reading-library-tab");
  await back.click();
  const completedEntry = recentBook(page, title);
  await completedEntry.getByText(/terminé/iu).waitFor();
  await bookOpener(page, title).click();
  await reading(page).getByText(passage, { exact: true }).waitFor();
  const bookmarks = await openBookmarks(page);
  await bookmarks.getByText("Ouvrage terminé", { exact: true }).waitFor();
  assert.equal(
    await bookmarks
      .getByRole("button", { name: /^Continuer ma lecture/u })
      .count(),
    0,
  );
  await bookmarks.locator(":scope > summary").click();

  await page.locator("#reader-settings > summary").click();
  await page.getByLabel("Taille du texte").press("End");
  await back.click();
  const message = await answerConfirmation(page, () =>
    chooseBookAction(page, title, "Marquer comme non lu"),
  );
  assert.ok(message.includes(title));
  await completedEntry.getByText("Non commencé", { exact: true }).waitFor();
  await bookOpener(page, title).click();
  await expectSectionProgress(page, "Lanterne", /non commencé/iu);

  const route = page.url();
  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  reopened.setDefaultTimeout(10_000);
  await reopened.clock.install({ time: new Date("2026-01-01T08:03:00Z") });
  await reopened.goto(route);
  await reopened.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  await reading(reopened).getByText(passage, { exact: true }).waitFor();
  await expectSectionProgress(reopened, "Lanterne", /non commencé/iu);
  assert.equal(await reopened.getByLabel("Taille du texte").inputValue(), "30");

  await centerPassage(reopened, passage);
  await reopened.clock.runFor(9_600);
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
  await page.locator("#reading-library-tab").click();
  const card = recentBook(page, title);
  await card.getByText("Terminé", { exact: true }).waitFor();
  await answerConfirmation(page, () =>
    chooseBookAction(page, title, "Marquer comme non lu"),
  );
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
  await continueReading(reopened);
  await reading(reopened)
    .getByText("L’herbe pousse au bord de l’eau.", { exact: true })
    .waitFor();
  await currentOutlineSection(reopened, "Prairie").waitFor();
});

test("Chrome preserves progress and the reading position during offline skimming", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique de feuilletage";
  const chapter = (number: number) => `Escale ${number}`;
  const passage = (number: number) => `Le carnet conserve le repère ${number}.`;
  const source = Array.from({ length: 14 }, (_, index) => {
    const number = index + 1;
    return `# ${chapter(number)}\n\n${passage(number)}`;
  }).join("\n\n");
  const opener = bookOpener(page, title);
  const toggle = page.getByRole("button", { name: "Feuilleter", exact: true });
  const icon = toggle.locator("svg");
  const label = toggle.locator(".reader-skim-label");
  const pause = toggle.locator(".reader-skim-pause");

  async function expectChapter(number: number) {
    await currentOutlineSection(page, chapter(number)).waitFor({
      state: "attached",
    });
    await reading(page).getByText(passage(number), { exact: true }).waitFor();
  }

  async function jump(number: number) {
    const outline = await openOutline(page);
    await outline
      .getByRole("button", { name: chapter(number), exact: true })
      .tap();
    await expectChapter(number);
  }

  await importBook(page, title, source);
  await opener.tap();
  await expectChapter(1);
  await jump(2);
  await centerPassage(page, passage(2));
  await page.clock.runFor(12_000);
  await expectSectionProgress(page, chapter(2), /^Terminé$/u);
  assert.equal(await toggle.count(), 1, "The reader offers a skimming toggle");
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.ok(await icon.isVisible());
  assert.equal(await label.count(), 1);
  assert.equal(await label.isVisible(), false);
  assert.equal(await pause.isVisible(), false);

  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await toggle.focus();
  await page.keyboard.press("Space");
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  await pause.waitFor({ state: "visible" });
  assert.equal(await icon.locator(".reader-skim-book").isVisible(), false);
  const pauseHeight = await pause.boundingBox();
  const iconBounds = await icon.boundingBox();
  assert.ok(
    pauseHeight && iconBounds && pauseHeight.height >= iconBounds.height * 0.6,
  );
  await jump(6);
  await centerPassage(page, passage(6));
  await page.clock.runFor(12_000);
  await expectSectionProgress(page, chapter(6), /^Non commencé(?:\.|$)/u);

  await page.getByLabel("Rechercher dans l’ouvrage", { exact: true }).tap();
  const query = page.getByRole("searchbox", { name: "Texte à rechercher" });
  await query.fill(passage(10));
  await expectChapter(10);
  await page.getByRole("button", { name: "Fermer la recherche" }).tap();
  await query.waitFor({ state: "hidden" });
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  await centerPassage(page, passage(10));
  await page.clock.runFor(12_000);
  await expectSectionProgress(page, chapter(10), /^Non commencé(?:\.|$)/u);

  await page.locator("#reading-library-tab").tap();
  await opener.waitFor();
  await page.reload();
  await page.waitForFunction(
    () => !navigator.onLine && Boolean(navigator.serviceWorker.controller),
  );
  await opener.tap();
  await expectChapter(2);
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await expectSectionProgress(page, chapter(2), /^Terminé$/u);

  // Reloading a live skim must also restore the real reading position.
  await toggle.tap();
  await jump(10);
  await page.reload();
  await expectChapter(2);
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");

  await toggle.tap();
  await jump(14);
  await centerPassage(page, passage(14));
  await page.clock.runFor(12_000);
  await expectSectionProgress(page, chapter(14), /^Non commencé(?:\.|$)/u);
  const before = await page.evaluate(() => scrollY);
  await toggle.tap();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await expectChapter(14);
  const after = await page.evaluate(() => scrollY);
  assert.ok(
    Math.abs(after - before) <= 2,
    `Skimming moved the viewport from ${before} to ${after}`,
  );
  await page.clock.runFor(3_000);
  await expectSectionProgress(page, chapter(14), /^(Non commencé|En cours)/u);
  await page.clock.runFor(12_000);
  await expectSectionProgress(page, chapter(14), /^Terminé$/u);
  await expectSectionProgress(page, chapter(6), /^Non commencé(?:\.|$)/u);
  await expectSectionProgress(page, chapter(10), /^Non commencé(?:\.|$)/u);

  await page.setViewportSize({ width: 1200, height: 844 });
  await label.waitFor({ state: "visible" });
  assert.equal(await label.textContent(), "Feuilleter");
  // Clear the sticky :hover left by the touch toggle before comparing idle styles.
  await page.touchscreen.tap(1, 1);
  await page.mouse.move(0, 0);
  const chromeStyle = (control: Locator) =>
    control.evaluate((element) => {
      const { color, fontWeight, padding, backgroundColor, border } =
        getComputedStyle(element);
      return { color, fontWeight, padding, backgroundColor, border };
    });
  const settings = page.locator("#reader-settings > summary");
  const idleStyle = await chromeStyle(toggle);
  assert.deepEqual(idleStyle, await chromeStyle(settings));
  await toggle.click();
  assert.notEqual(
    (await chromeStyle(toggle)).backgroundColor,
    idleStyle.backgroundColor,
  );
  await pause.waitFor({ state: "visible" });
});
