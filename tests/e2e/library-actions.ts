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

export async function chooseRenamedEditionImport(page: Page, file: TestFile) {
  const chooser = await openFilePicker(
    page,
    page.getByRole("button", {
      name: "Choisir un ouvrage à remplacer",
      exact: true,
    }),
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
      name: title,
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
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer,
  });
  const choice = importChoice(page);
  await choice.waitFor();
  assert.ok(
    (await choice.getByLabel("Ouvrage à remplacer").innerText()).includes(
      title,
    ),
  );
  await chooseImportAction(page, accept ? "Remplacer l’édition" : "Annuler");
}

export function importChoice(page: Page) {
  return page.getByRole("dialog", { name: "Importer une autre édition" });
}

export async function chooseImportAction(
  page: Page,
  action: "Remplacer l’édition" | "Créer une copie" | "Annuler",
) {
  const choice = importChoice(page);
  await choice.getByRole("button", { name: action, exact: true }).click();
  await choice.waitFor({ state: "hidden" });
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
