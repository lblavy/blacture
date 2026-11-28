import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

type TestFile = { name: string; mimeType: string; buffer: Buffer };

async function openFilePicker(page: Page, trigger: Locator) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    trigger.click(),
  ]);
  return chooser;
}

export async function chooseImport(page: Page, file: TestFile) {
  const chooser = await openFilePicker(
    page,
    page.getByRole("button", { name: "Importer", exact: true }),
  );
  await chooser.setFiles(file);
}

export function catalogueBook(page: Page, title: string) {
  return page
    .locator("#catalog")
    .getByRole("button", { name: title, exact: true });
}

export function recentBook(page: Page, title: string) {
  return page.locator("#latest-reading").filter({
    has: page.getByText(title, { exact: true }),
  });
}

export function bookOpener(page: Page, title: string) {
  return catalogueBook(page, title).or(
    recentBook(page, title).getByRole("button", {
      name: "Reprendre la dernière consultation",
      exact: true,
    }),
  );
}

export function bookActions(page: Page, title: string) {
  return page.getByLabel(`Actions pour ${title}`, { exact: true }).or(
    page.getByLabel(`Actions pour ${title} (dernière consultation)`, {
      exact: true,
    }),
  );
}

export async function chooseBookAction(
  page: Page,
  title: string,
  name: string,
) {
  const trigger = bookActions(page, title);
  await trigger.click();
  await trigger
    .locator("..")
    .getByRole("button", { name, exact: true })
    .click();
}

export async function chooseReplacement(
  page: Page,
  title: string,
  buffer: Buffer,
  accept: boolean,
) {
  const actions = bookActions(page, title);
  await actions.click();
  const chooser = await openFilePicker(
    page,
    actions
      .locator("..")
      .getByRole("button", { name: "Remplacer l’édition", exact: true }),
  );
  const [confirmation] = await Promise.all([
    page.waitForEvent("dialog").then(async (dialog) => {
      const response = { type: dialog.type(), message: dialog.message() };
      if (accept) await dialog.accept();
      else await dialog.dismiss();
      return response;
    }),
    chooser.setFiles({
      name: `${title}.md`,
      mimeType: "text/markdown",
      buffer,
    }),
  ]);
  assert.equal(confirmation.type, "confirm");
  assert.ok(confirmation.message.includes(title));
}

export async function openSettings(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Paramètres" });
  if (!(await dialog.isVisible())) {
    await page.getByRole("button", { name: "Paramètres", exact: true }).click();
    await dialog.waitFor();
  }
  return dialog;
}

export async function closeSettings(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Paramètres" });
  if (await dialog.isVisible()) {
    await dialog.getByRole("button", { name: "Fermer les paramètres" }).click();
    await dialog.waitFor({ state: "hidden" });
  }
}
