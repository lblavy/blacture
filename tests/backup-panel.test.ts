import { afterEach, expect, it, vi } from "vitest";
import { mountBackupPanel } from "../src/backup/backup-panel";
import type { CatalogEntry } from "../src/storage";

const {
  exportBookBackup,
  exportPreviousEdition,
  deleteBookEverywhere,
  encodeBookArchive,
} = vi.hoisted(() => ({
  exportBookBackup: vi.fn(),
  exportPreviousEdition: vi.fn(),
  deleteBookEverywhere: vi.fn(),
  encodeBookArchive: vi.fn(),
}));
vi.mock("../src/storage", () => ({
  exportBookBackup,
  exportPreviousEdition,
  deleteBookEverywhere,
}));
vi.mock("../src/backup/book-archive", () => ({
  encodeBookArchive,
}));

const entry: CatalogEntry = {
  key: "one",
  title: "Carnet / histoire ?",
  firstFragmentId: undefined,
  resourceBytes: 0,
};
const snapshot = { book: { title: entry.title } };

function setup(onLibraryChanged?: () => void, onBusyChanged?: () => void) {
  document.body.innerHTML = `
    <p id="book-backup-status"></p>
    <button id="book-backup-cancel">Annuler</button>`;
  const library = {
    status: document.querySelector<HTMLElement>("#book-backup-status")!,
    cancel: document.querySelector<HTMLButtonElement>("#book-backup-cancel")!,
  };
  const panel = mountBackupPanel(library, onLibraryChanged, onBusyChanged);
  return { panel, library };
}

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function mockDownload() {
  encodeBookArchive.mockResolvedValue(new Blob());
  const createObjectURL = vi.fn().mockReturnValue("blob:archive");
  const revokeObjectURL = vi.fn();
  class ArchiveURL extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = revokeObjectURL;
  }
  vi.stubGlobal("URL", ArchiveURL);
  vi.useFakeTimers();
  const saved = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved(this.download);
  });
  return { saved, revokeObjectURL };
}

it("exporte directement l’ouvrage demandé avec un nom de fichier sûr", async () => {
  const view = setup();
  exportBookBackup.mockResolvedValue(snapshot);
  const { saved, revokeObjectURL } = mockDownload();
  view.panel.exportEdition(entry);
  await view.panel.settleForUpdate().then((release) => {
    release();
  });
  expect(view.library.status.textContent).toBe("Opération annulée.");
  view.panel.exportEdition(entry);
  await vi.waitFor(() =>
    expect(saved).toHaveBeenCalledWith("Carnet   histoire-sauvegarde.blacture"),
  );
  expect(encodeBookArchive).toHaveBeenCalledWith(
    snapshot,
    expect.any(AbortSignal),
  );
  expect(exportBookBackup).toHaveBeenLastCalledWith(
    entry.key,
    expect.any(AbortSignal),
  );
  await vi.advanceTimersByTimeAsync(1_000);
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:archive");
});

it("permet d’exporter l’édition précédente quand elle a été conservée", async () => {
  const view = setup();
  view.panel.exportEdition(entry, true);
  expect(view.panel.busy).toBe(false);
  expect(exportPreviousEdition).not.toHaveBeenCalled();
  exportPreviousEdition.mockResolvedValueOnce(snapshot);
  const { saved } = mockDownload();
  view.panel.exportEdition({ ...entry, hasPreviousEdition: true }, true);
  await vi.waitFor(() =>
    expect(saved).toHaveBeenCalledWith(
      "Carnet   histoire-edition-precedente.blacture",
    ),
  );
  expect(exportPreviousEdition).toHaveBeenCalledWith(
    entry.key,
    expect.any(AbortSignal),
  );
  expect(exportBookBackup).not.toHaveBeenCalled();
});

it("supprime l’ouvrage sur tous les appareils seulement après confirmation", async () => {
  const onLibraryChanged = vi.fn();
  const view = setup(onLibraryChanged);
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  view.panel.remove(entry);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining(entry.title));
  expect(confirm).toHaveBeenCalledWith(
    expect.stringMatching(
      /tous vos appareils.+progression.+signets.+édition précédente.+Google Drive/su,
    ),
  );
  expect(deleteBookEverywhere).not.toHaveBeenCalled();
  expect(onLibraryChanged).not.toHaveBeenCalled();
  expect(view.panel.busy).toBe(false);

  view.panel.remove(entry);
  await vi.waitFor(() =>
    expect(view.library.status.textContent).toContain(
      "supprimé de la bibliothèque",
    ),
  );
  expect(deleteBookEverywhere).toHaveBeenCalledExactlyOnceWith(
    entry.key,
    expect.any(AbortSignal),
  );
  expect(onLibraryChanged).toHaveBeenCalledOnce();
  expect(view.panel.busy).toBe(false);
});

it("signale une suppression qui échoue et rend les commandes disponibles", async () => {
  const onLibraryChanged = vi.fn();
  const view = setup(onLibraryChanged);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  deleteBookEverywhere.mockRejectedValueOnce(new Error("écriture interrompue"));
  view.panel.remove(entry);
  await vi.waitFor(() =>
    expect(view.library.status.textContent).toContain(
      "Impossible de supprimer",
    ),
  );
  expect(onLibraryChanged).not.toHaveBeenCalled();
  expect(view.library.status.hasAttribute("data-error")).toBe(true);
  expect(view.panel.busy).toBe(false);
});

it("annule depuis la bibliothèque et empêche le lancement simultané d’un export", async () => {
  const onBusyChanged = vi.fn();
  const view = setup(undefined, onBusyChanged);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  deleteBookEverywhere.mockImplementation(
    (_key, signal: AbortSignal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );

  expect(onBusyChanged).not.toHaveBeenCalled();
  view.panel.remove(entry);
  expect(view.panel.busy).toBe(true);
  expect(onBusyChanged).toHaveBeenCalledOnce();
  expect(view.library.cancel.hidden).toBe(false);
  view.panel.exportEdition(entry);
  expect(exportBookBackup).not.toHaveBeenCalled();

  view.library.cancel.click();
  await vi.waitFor(() =>
    expect(view.library.status.textContent).toBe("Opération annulée."),
  );
  expect(onBusyChanged).toHaveBeenCalledTimes(2);
  expect(view.panel.busy).toBe(false);
  expect(view.library.cancel.hidden).toBe(true);
});
