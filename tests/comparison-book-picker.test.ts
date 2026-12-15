import { expect, it, vi } from "vitest";
import page from "../index.html?raw";
import {
  mountComparisonBookPicker,
  type ComparisonBookCandidate,
} from "../src/reader/comparison-book-picker";

const openBook: ComparisonBookCandidate = {
  editionKey: "open-book",
  title: "Les Marées",
  isOpen: true,
  section: "Le Port",
};
const closedBook: ComparisonBookCandidate = {
  editionKey: "closed-book",
  title: "L’Atlas",
  isOpen: false,
};

function prepare(
  candidates: ComparisonBookCandidate[] = [closedBook, openBook],
) {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const controls = {
    trigger: get<HTMLButtonElement>("reader-compare-book-trigger"),
    menu: get<HTMLDetailsElement>("reader-comparison-layout"),
    dialog: get<HTMLDialogElement>("reader-compare-book-dialog"),
    openTabs: get("reader-compare-book-tabs"),
    library: get("reader-compare-book-library"),
    showLibrary: get<HTMLButtonElement>("reader-compare-book-show-library"),
    status: get("reader-compare-book-status"),
    close: get<HTMLButtonElement>("reader-compare-book-close"),
  };
  const { dialog } = controls;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
  };
  const listCandidates = vi.fn().mockResolvedValue(candidates);
  const choose = vi
    .fn<
      (candidate: ComparisonBookCandidate, signal: AbortSignal) => Promise<void>
    >()
    .mockResolvedValue(undefined);
  const picker = mountComparisonBookPicker(controls, {
    listCandidates,
    choose,
  });
  const open = () => {
    controls.menu.open = true;
    controls.trigger.click();
  };
  return { ...controls, listCandidates, choose, open, picker };
}

it("présente d’abord les onglets et révèle les autres ouvrages sur demande", async () => {
  const picker = prepare();
  picker.open();
  expect(picker.menu.open).toBe(false);
  expect(picker.dialog.open).toBe(true);
  await vi.waitFor(() => expect(picker.openTabs.hidden).toBe(false));
  const openChoice = picker.openTabs.querySelector("button")!;
  expect(openChoice.textContent).toContain(openBook.title);
  expect(openChoice.textContent).toContain(openBook.section);
  expect(picker.library.hidden).toBe(true);
  expect(picker.showLibrary.hidden).toBe(false);

  picker.showLibrary.click();
  const closedChoice = picker.library.querySelector("button")!;
  expect(picker.library.hidden).toBe(false);
  expect(document.activeElement).toBe(closedChoice);
  closedChoice.click();
  await vi.waitFor(() => expect(picker.dialog.open).toBe(false));
  expect(picker.choose).toHaveBeenCalledWith(
    closedBook,
    expect.any(AbortSignal),
  );
  expect(picker.choose.mock.lastCall?.[1].aborted).toBe(false);
});

it("ouvre directement la bibliothèque sans autre onglet et restaure le focus à la fermeture", async () => {
  const picker = prepare([closedBook]);
  picker.open();
  await vi.waitFor(() => expect(picker.library.hidden).toBe(false));
  expect(picker.openTabs.hidden).toBe(true);
  expect(picker.showLibrary.hidden).toBe(true);
  picker.close.click();
  expect(picker.dialog.open).toBe(false);
  expect(document.activeElement).toBe(picker.menu.querySelector("summary"));
});

it("évite les doubles sélections et permet de réessayer après un échec", async () => {
  const picker = prepare([openBook]);
  picker.choose.mockRejectedValueOnce(new Error("unavailable"));
  picker.open();
  await vi.waitFor(() => expect(picker.openTabs.hidden).toBe(false));
  const choice = picker.openTabs.querySelector("button")!;
  choice.click();
  choice.click();
  expect(picker.choose).toHaveBeenCalledTimes(1);
  await vi.waitFor(() =>
    expect(picker.status.hasAttribute("data-error")).toBe(true),
  );
  expect(picker.dialog.open).toBe(true);
  choice.click();
  await vi.waitFor(() => expect(picker.dialog.open).toBe(false));
  expect(picker.choose).toHaveBeenCalledTimes(2);
});

it("ignore un chargement devenu obsolète après fermeture et réouverture", async () => {
  const picker = prepare([closedBook]);
  let resolveFirst!: (candidates: ComparisonBookCandidate[]) => void;
  picker.listCandidates.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveFirst = resolve;
    }),
  );
  picker.open();
  picker.picker.close(false);
  picker.open();
  await vi.waitFor(() => expect(picker.library.hidden).toBe(false));
  resolveFirst([openBook]);
  await Promise.resolve();
  expect(picker.openTabs.hidden).toBe(true);
  expect(picker.library.textContent).toContain(closedBook.title);
});

it("signale l’absence de livres et l’échec du chargement", async () => {
  const picker = prepare([]);
  picker.open();
  await vi.waitFor(() =>
    expect(picker.status.textContent).toContain("Aucun autre ouvrage"),
  );
  expect(picker.dialog.open).toBe(true);
  picker.close.click();
  picker.listCandidates.mockRejectedValueOnce(new Error("unavailable"));
  picker.open();
  await vi.waitFor(() =>
    expect(picker.status.hasAttribute("data-error")).toBe(true),
  );
  expect(picker.status.textContent).toContain("Impossible de charger");
});

it.each(["close", "cancel"])(
  "annule un choix en cours à la fermeture native (%s)",
  async (event) => {
    const picker = prepare([openBook]);
    let signal: AbortSignal | undefined;
    picker.choose.mockImplementation(
      (_candidate, currentSignal: AbortSignal) => {
        signal = currentSignal;
        return new Promise<void>(() => {});
      },
    );
    picker.open();
    await vi.waitFor(() => expect(picker.openTabs.hidden).toBe(false));
    picker.openTabs.querySelector("button")!.click();
    if (event === "close") picker.dialog.close();
    else picker.dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(picker.dialog.open).toBe(false);
    expect(signal?.aborted).toBe(true);
  },
);
