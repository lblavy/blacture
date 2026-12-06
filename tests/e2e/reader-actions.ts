import type { Page } from "playwright-core";

export async function openOutline(page: Page) {
  const outline = page.locator("#reader-toc-panel");
  if ((await outline.getAttribute("open")) === null)
    await outline.locator(":scope > summary").click();
  return outline;
}

export function currentOutlineSection(page: Page, title: string) {
  const escapedTitle = title.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return page
    .locator('#reader-toc button[aria-current="location"]')
    .filter({ hasText: new RegExp(`^${escapedTitle}(?: \\([^)]*\\))?$`, "u") });
}

export function sectionCheck(page: Page, title: string) {
  return page.locator("#reader-toc").getByRole("checkbox", {
    name: `Lecture de ${title}`,
    exact: true,
    includeHidden: true,
  });
}

export async function expectSectionProgress(
  page: Page,
  title: string,
  status: RegExp | string,
) {
  await sectionCheck(page, title)
    .locator("..")
    .locator(".outline-progress-description")
    .filter({ hasText: status })
    .waitFor({ state: "attached" });
}

export async function markSectionRead(page: Page, title: string) {
  await openOutline(page);
  await sectionCheck(page, title).click();
  await expectSectionProgress(page, title, "Terminé");
}
