import { afterEach, expect, it, vi } from "vitest";
import { mountBackupPanel } from "../src/backup/backup-panel";
import type { CatalogEntry } from "../src/storage";

const {
  exportBookBackup,
  exportPreviousEdition,
  removeLocalEdition,
  restoreBookBackup,
  encodeBookArchive,
  inspectBookArchive,
  decodeBookArchive,
  BackupAlreadyPresentError,
} = vi.hoisted(() => ({
  exportBookBackup: vi.fn(),
  exportPreviousEdition: vi.fn(),
  removeLocalEdition: vi.fn(),
  restoreBookBackup: vi.fn(),
  encodeBookArchive: vi.fn(),
  inspectBookArchive: vi.fn(),
  decodeBookArchive: vi.fn(),
  BackupAlreadyPresentError: class extends Error {},
}));
vi.mock("../src/storage", () => ({
  exportBookBackup,
  exportPreviousEdition,
  removeLocalEdition,
  restoreBookBackup,
  BackupAlreadyPresentError,
}));
vi.mock("../src/backup/book-archive", () => ({
  encodeBookArchive,
  inspectBookArchive,
  decodeBookArchive,
}));

const entry: CatalogEntry = {
  key: "one",
  title: "Carnet / histoire ?",
  firstFragmentId: undefined,
  resourceBytes: 0,
};
const snapshot = { book: { title: entry.title } };

function setup(onRestored?: () => void, onBusyChanged?: () => void) {
  document.body.innerHTML = `
    <details id="backup-panel">
      <input type="file" id="backup-file" />
      <button id="backup-inspect">Vérifier</button>
      <button id="backup-restore">Restaurer</button>
      <button id="backup-cancel">Annuler</button>
      <p id="backup-status"></p>
    </details>
    <p id="book-backup-status"></p>
    <button id="book-backup-cancel">Annuler</button>`;
  const details = document.querySelector<HTMLDetailsElement>("#backup-panel")!;
  const file = details.querySelector<HTMLInputElement>("#backup-file")!;
  const button = (id: string) => details.querySelector<HTMLButtonElement>(id)!;
  const status = details.querySelector("#backup-status")!;
  const library = {
    status: document.querySelector<HTMLElement>("#book-backup-status")!,
    cancel: document.querySelector<HTMLButtonElement>("#book-backup-cancel")!,
  };
  const panel = mountBackupPanel(details, library, onRestored, onBusyChanged);
  const pickFile = () => {
    const selected = new File(["témoin"], "sauvegarde.blacture");
    Object.defineProperty(file, "files", {
      value: { item: () => selected, length: 1 },
      configurable: true,
    });
    file.dispatchEvent(new Event("change"));
    return selected;
  };
  return { panel, details, library, file, button, status, pickFile };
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
  expect(view.status.textContent).toBe("");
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

it("vérifie un fichier sans catalogue et signale une archive invalide", async () => {
  const view = setup();
  const file = view.pickFile();
  inspectBookArchive.mockResolvedValueOnce({
    title: "Témoin",
    hasProgress: true,
  });
  inspectBookArchive.mockRejectedValueOnce(new Error("invalide"));
  const verify = view.button("#backup-inspect");
  verify.click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain(
      "Données de progression présentes",
    ),
  );
  expect(inspectBookArchive).toHaveBeenCalledWith(
    file,
    expect.any(AbortSignal),
  );
  verify.click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("invalide ou incomplète"),
  );
  expect(view.file.disabled).toBe(false);
});

it("restaure seulement après validation puis rafraîchit la bibliothèque", async () => {
  const onRestored = vi.fn();
  const view = setup(onRestored);
  const restore = view.button("#backup-restore");
  expect(restore.disabled).toBe(true);
  const selected = view.pickFile();
  decodeBookArchive.mockRejectedValueOnce(new Error("invalide"));
  decodeBookArchive.mockResolvedValueOnce(snapshot);
  restore.click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("invalide ou incomplète"),
  );
  expect(restoreBookBackup).not.toHaveBeenCalled();
  expect(onRestored).not.toHaveBeenCalled();
  restore.click();
  await vi.waitFor(() => expect(view.status.textContent).toContain("restauré"));
  expect(decodeBookArchive).toHaveBeenCalledWith(
    selected,
    expect.any(AbortSignal),
  );
  expect(restoreBookBackup).toHaveBeenCalledWith(
    snapshot,
    expect.any(AbortSignal),
  );
  expect(onRestored).toHaveBeenCalledOnce();
});

it("conserve l’ouvrage existant et explique le refus de la restauration", async () => {
  const onRestored = vi.fn();
  const view = setup(onRestored);
  view.pickFile();
  decodeBookArchive.mockResolvedValue(snapshot);
  restoreBookBackup.mockRejectedValue(new BackupAlreadyPresentError());
  view.button("#backup-restore").click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("déjà dans la bibliothèque"),
  );
  expect(onRestored).not.toHaveBeenCalled();
});

it.each([
  [
    new DOMException("quota", "QuotaExceededError"),
    "Espace de stockage insuffisant",
  ],
  [new Error("écriture interrompue"), "Impossible de restaurer cet ouvrage"],
])(
  "signale un défaut d’écriture et rend les commandes disponibles (%#)",
  async (error, message) => {
    const onRestored = vi.fn();
    const view = setup(onRestored);
    view.pickFile();
    decodeBookArchive.mockResolvedValue(snapshot);
    restoreBookBackup.mockRejectedValue(error);
    view.button("#backup-restore").click();
    await vi.waitFor(() => expect(view.status.textContent).toContain(message));
    expect(onRestored).not.toHaveBeenCalled();
    expect(view.file.disabled).toBe(false);
  },
);

it("retire l’ouvrage demandé seulement après confirmation et rafraîchit la bibliothèque", async () => {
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
      /progression locale.+édition précédente.+Google Drive/su,
    ),
  );
  expect(removeLocalEdition).not.toHaveBeenCalled();
  expect(onLibraryChanged).not.toHaveBeenCalled();
  expect(view.panel.busy).toBe(false);

  view.panel.remove(entry);
  await vi.waitFor(() =>
    expect(view.library.status.textContent).toContain("retiré de cet appareil"),
  );
  expect(removeLocalEdition).toHaveBeenCalledExactlyOnceWith(
    entry.key,
    expect.any(AbortSignal),
  );
  expect(onLibraryChanged).toHaveBeenCalledOnce();
  expect(view.panel.busy).toBe(false);
});

it("signale un retrait qui échoue dans la bibliothèque et rend les commandes disponibles", async () => {
  const onLibraryChanged = vi.fn();
  const view = setup(onLibraryChanged);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  removeLocalEdition.mockRejectedValueOnce(new Error("écriture interrompue"));
  view.panel.remove(entry);
  await vi.waitFor(() =>
    expect(view.library.status.textContent).toContain("Impossible de retirer"),
  );
  expect(onLibraryChanged).not.toHaveBeenCalled();
  expect(view.library.status.hasAttribute("data-error")).toBe(true);
  expect(view.panel.busy).toBe(false);
});

it("annule depuis la bibliothèque et empêche le lancement simultané d’une restauration", async () => {
  const onBusyChanged = vi.fn();
  const view = setup(undefined, onBusyChanged);
  view.pickFile();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  removeLocalEdition.mockImplementation(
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
  expect(view.button("#backup-cancel").hidden).toBe(true);
  const restore = view.button("#backup-restore");
  expect(restore.disabled).toBe(true);
  restore.click();
  expect(restoreBookBackup).not.toHaveBeenCalled();

  view.library.cancel.click();
  await vi.waitFor(() =>
    expect(view.library.status.textContent).toBe("Opération annulée."),
  );
  expect(onBusyChanged).toHaveBeenCalledTimes(2);
  expect(view.panel.busy).toBe(false);
  expect(view.library.cancel.hidden).toBe(true);
  expect(restore.disabled).toBe(false);
});
