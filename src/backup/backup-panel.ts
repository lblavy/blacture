import { setStatusMessage } from "../status-message";
import {
  deleteBookEverywhere,
  exportBookBackup,
  exportPreviousEdition,
  type CatalogEntry,
} from "../storage";

type BackupOutcome = string | { error: string };
interface BackupFeedback {
  status: HTMLElement;
  cancel: HTMLButtonElement;
}

interface LibraryBackupControls extends BackupFeedback {
  button: HTMLButtonElement;
  settleReading: () => Promise<void>;
}

function archiveName(title: string, previous: boolean) {
  const base = title
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, " ")
    .trim()
    .slice(0, 100);
  const suffix = previous ? "edition-precedente" : "sauvegarde";
  return `${base || "Ouvrage"}-${suffix}.blacture`;
}

function download(archive: Blob, filename: string) {
  const url = URL.createObjectURL(archive);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function mountBackupPanel(
  library: BackupFeedback,
  onLibraryChanged?: () => void,
  onBusyChanged?: () => void,
  wholeLibrary?: LibraryBackupControls,
) {
  let operation: AbortController | undefined;
  let feedback = library;
  let pending = Promise.resolve();
  let frozen = false;
  let importing = false;

  function isBusy() {
    return Boolean(operation) || frozen;
  }

  function updateControls() {
    for (const target of [library, wholeLibrary]) {
      if (!target) continue;
      target.cancel.hidden = !operation || feedback !== target;
      target.cancel.disabled = operation?.signal.aborted === true;
    }
    if (wholeLibrary) wholeLibrary.button.disabled = isBusy() || importing;
  }

  async function run(
    signal: AbortSignal,
    action: (signal: AbortSignal) => Promise<BackupOutcome>,
    failure: string,
  ) {
    const { status } = feedback;
    try {
      const outcome = await action(signal);
      if (typeof outcome === "string") setStatusMessage(status, outcome);
      else setStatusMessage(status, outcome.error, true);
    } catch {
      setStatusMessage(
        status,
        signal.aborted ? "Opération annulée." : failure,
        !signal.aborted,
      );
    } finally {
      operation = undefined;
      updateControls();
      onBusyChanged?.();
    }
  }

  function start(
    message: string,
    action: (signal: AbortSignal) => Promise<BackupOutcome>,
    failure: string,
    target = library,
  ) {
    feedback = target;
    operation = new AbortController();
    setStatusMessage(target.status, message);
    pending = run(operation.signal, action, failure);
    updateControls();
    onBusyChanged?.();
  }

  function exportEdition(entry: CatalogEntry, previous = false) {
    if (isBusy() || (previous && !entry.hasPreviousEdition)) return;
    start(
      "Préparation de la sauvegarde…",
      async (signal) => {
        const { encodeBookArchive } = await import("./book-archive");
        signal.throwIfAborted();
        const readSnapshot = previous
          ? exportPreviousEdition
          : exportBookBackup;
        const snapshot = await readSnapshot(entry.key, signal);
        if (!snapshot)
          return { error: "Aucune édition précédente à exporter." };
        const archive = await encodeBookArchive(snapshot, signal);
        signal.throwIfAborted();
        download(archive, archiveName(snapshot.book.title, previous));
        return `Téléchargement de la sauvegarde de « ${snapshot.book.title} » lancé.`;
      },
      "Impossible d’exporter cet ouvrage.",
    );
  }

  function exportWholeLibrary() {
    if (!wholeLibrary || isBusy() || importing) return;
    const { status, settleReading } = wholeLibrary;
    start(
      "Préparation de la sauvegarde de la bibliothèque…",
      async (signal) => {
        const { exportLibraryBackup } = await import("./library-backup");
        await settleReading();
        signal.throwIfAborted();
        const { archive } = await exportLibraryBackup(signal, (done, total) => {
          setStatusMessage(
            status,
            `Sauvegarde des ouvrages (${done + 1}/${total})…`,
          );
        });
        signal.throwIfAborted();
        const date = new Date().toISOString().slice(0, 10);
        download(archive, `Blacture-bibliotheque-${date}.blacture`);
        return "Téléchargement de la sauvegarde de la bibliothèque lancé.";
      },
      "Impossible d’exporter la bibliothèque.",
      wholeLibrary,
    );
  }

  function remove({ key, title }: CatalogEntry) {
    if (isBusy()) return;
    const confirmed = window.confirm(
      `Supprimer « ${title} » sur tous vos appareils ?\n\nL’ouvrage, sa progression, ses signets et la sauvegarde interne de l’édition précédente seront supprimés de la bibliothèque. Si cet appareil est déjà associé à Google Drive, la suppression sera appliquée sur les autres appareils à leur prochaine synchronisation avec le même compte. Les fichiers internes déjà dans Drive et les sauvegardes exportées sont conservés.`,
    );
    if (!confirmed) return;
    start(
      "Suppression de l’ouvrage en cours…",
      async (signal) => {
        const shared = await deleteBookEverywhere(key, signal);
        onLibraryChanged?.();
        const removed = `Ouvrage « ${title} » supprimé de la bibliothèque.`;
        return shared
          ? `${removed} La suppression se propage à la prochaine synchronisation Google Drive.`
          : removed;
      },
      "Impossible de supprimer cet ouvrage de la bibliothèque.",
    );
  }
  function cancel() {
    operation?.abort();
    updateControls();
  }
  library.cancel.addEventListener("click", cancel);
  wholeLibrary?.cancel.addEventListener("click", cancel);
  wholeLibrary?.button.addEventListener("click", exportWholeLibrary);
  updateControls();

  return {
    exportEdition,
    remove,
    setImportBusy(busy: boolean) {
      importing = busy;
      updateControls();
    },
    get busy() {
      return isBusy();
    },
    async settleForUpdate() {
      frozen = true;
      operation?.abort();
      updateControls();
      onBusyChanged?.();
      await pending;
      return () => {
        frozen = false;
        updateControls();
        onBusyChanged?.();
      };
    },
  };
}
