import type { Page } from "playwright-core";

export function bookmarkPanel(page: Page) {
  return page.locator("#reader-bookmarks");
}

export async function openBookmarks(page: Page) {
  const panel = bookmarkPanel(page);
  const toggle = panel.locator(":scope > summary");
  await toggle.waitFor();
  if ((await panel.getAttribute("open")) === null) await toggle.click();
  return panel;
}

export function bookmarkRows(page: Page) {
  return page.locator("#reader-bookmark-list > li:has(.bookmark-open)");
}

export async function centerBookmarkParagraph(page: Page, excerpt: string) {
  const paragraph = page
    .locator("#fragment-preview")
    .getByText(excerpt, { exact: true });
  await paragraph.evaluate(async (element) => {
    // Leave space around the fixture text so a short first or last passage can be centered.
    const reader = element.closest<HTMLElement>("article")!;
    reader.style.paddingBlock = "60vh";
    element.scrollIntoView({ block: "center" });
    const toolbar = document.querySelector("#reader-toolbar")!;
    for (let step = 0; step < 2; step++) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      const toolbarBottom = toolbar.getBoundingClientRect().bottom;
      const { top, height } = element.getBoundingClientRect();
      window.scrollBy(0, top + height / 2 - (toolbarBottom + innerHeight) / 2);
    }
  });
}

export async function addBookmarkHere(page: Page, excerpt: string) {
  const panel = await openBookmarks(page);
  await panel.locator("#reader-bookmark-target").getByText(excerpt).waitFor();
  await panel
    .getByRole("button", { name: "Ajouter un signet ici", exact: true })
    .click();
  const row = bookmarkRows(page).filter({ hasText: excerpt });
  try {
    await row.waitFor();
  } catch (error) {
    throw new Error(`Panneau Signets : ${await panel.innerText()}`, {
      cause: error,
    });
  }
  return row;
}

export async function continueReading(page: Page) {
  const panel = await openBookmarks(page);
  await panel.getByRole("button", { name: /^Continuer ma lecture/u }).click();
}
