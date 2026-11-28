import { setStatusMessage } from "../status-message";
import {
  BackupAlreadyPresentError,
  exportBookBackup,
  exportPreviousEdition,
  removeLocalEdition,
  restoreBookBackup,
  type CatalogEntry,
} from "../storage";

const invalidArchiveMessage = "Cette sauvegarde est invalide ou incomplète.";
type BackupOutcome = string | { error: string };
interface BackupFeedback {
  status: HTMLElement;
  cancel: HTMLButtonElement;
}

interface BackupOperation {
  controller: AbortController;
  feedback: BackupFeedback;
}

function archiveName(title: string, previous: boolean) {
  const base = title
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, " ")
    .trim()
    .slice(0, 100);
  const suffix = previous ? "edition-precedente" : "sauvegarde";
  return `${base || "Ouvrage"}-${suffix}.blacture`;
}

function download(archive: Blob, title: string, previous: boolean) {
  const url = URL.createObjectURL(archive);
  const link = document.createElement("a");
  link.href = url;
  link.download = archiveName(title, previous);
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function mountBackupPanel(
  panel: HTMLDetailsElement,
  library: BackupFeedback,
  onLibraryChanged?: () => void,
  onBusyChanged?: () => void,
) {
  function element<T extends HTMLElement>(name: string): T {
    const target = panel.querySelector<T>(`#backup-${name}`);
    if (!target) throw new Error(`Élément de sauvegarde absent : ${name}`);
    return target;
  }

  const file = element<HTMLInputElement>("file");
  const inspectButton = element<HTMLButtonElement>("inspect");
  const restoreButton = element<HTMLButtonElement>("restore");
  const settings = {
    cancel: element<HTMLButtonElement>("cancel"),
    status: element("status"),
  };
  let operation: BackupOperation | undefined;
  let pending = Promise.resolve();
  let frozen = false;

  function isBusy() {
    return Boolean(operation) || frozen;
  }

  function updateControls() {
    const busy = isBusy();
    file.disabled = busy;
    inspectButton.disabled = busy || !file.files?.length;
    restoreButton.disabled = inspectButton.disabled;
    for (const feedback of [library, settings]) {
      feedback.cancel.hidden = operation?.feedback !== feedback;
      feedback.cancel.disabled = operation?.controller.signal.aborted === true;
    }
  }

  async function run(
    { controller, feedback }: BackupOperation,
    action: (signal: AbortSignal) => Promise<BackupOutcome>,
    failure: string,
  ) {
    const { status } = feedback;
    try {
      const outcome = await action(controller.signal);
      if (typeof outcome === "string") setStatusMessage(status, outcome);
      else setStatusMessage(status, outcome.error, true);
    } catch {
      setStatusMessage(
        status,
        controller.signal.aborted ? "Opération annulée." : failure,
        !controller.signal.aborted,
      );
    } finally {
      operation = undefined;
      updateControls();
      onBusyChanged?.();
    }
  }

  function start(
    feedback: BackupFeedback,
    message: string,
    action: (signal: AbortSignal) => Promise<BackupOutcome>,
    failure: string,
  ) {
    operation = { controller: new AbortController(), feedback };
    setStatusMessage(feedback.status, message);
    pending = run(operation, action, failure);
    updateControls();
    onBusyChanged?.();
  }

  function exportEdition(entry: CatalogEntry, previous = false) {
    if (isBusy() || (previous && !entry.hasPreviousEdition)) return;
    start(
      library,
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
        download(archive, snapshot.book.title, previous);
        return `Téléchargement de la sauvegarde de « ${snapshot.book.title} » lancé.`;
      },
      "Impossible d’exporter cet ouvrage.",
    );
  }

  function remove({ key, title }: CatalogEntry) {
    if (isBusy()) return;
    const confirmed = window.confirm(
      `Retirer « ${title} » de cet appareil ?\n\nL’ouvrage, sa progression locale et toute sauvegarde locale de l’édition précédente seront retirés. Les données déjà synchronisées restent dans Google Drive.`,
    );
    if (!confirmed) return;
    start(
      library,
      "Retrait local en cours…",
      async (signal) => {
        await removeLocalEdition(key, signal);
        onLibraryChanged?.();
        return `Ouvrage « ${title} » retiré de cet appareil.`;
      },
      "Impossible de retirer cet ouvrage de l’appareil.",
    );
  }
  inspectButton.addEventListener("click", () => {
    const selected = file.files?.item(0);
    if (!selected || isBusy()) return;
    start(
      settings,
      "Vérification de la sauvegarde…",
      async (signal) => {
        const { inspectBookArchive } = await import("./book-archive");
        const info = await inspectBookArchive(selected, signal);
        signal.throwIfAborted();
        const contents = info.hasProgress
          ? "Données de progression présentes."
          : "Aucune donnée de progression.";
        return `Intégrité vérifiée pour « ${info.title} ». ${contents}`;
      },
      invalidArchiveMessage,
    );
  });
  restoreButton.addEventListener("click", () => {
    const selected = file.files?.item(0);
    if (!selected || isBusy()) return;
    start(
      settings,
      "Vérification avant restauration…",
      async (signal) => {
        const { decodeBookArchive } = await import("./book-archive");
        const snapshot = await decodeBookArchive(selected, signal);
        signal.throwIfAborted();
        setStatusMessage(settings.status, "Restauration locale…");
        try {
          await restoreBookBackup(snapshot, signal);
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof BackupAlreadyPresentError)
            return "Cet ouvrage est déjà dans la bibliothèque. La restauration n’a rien modifié.";
          if (
            error instanceof DOMException &&
            error.name === "QuotaExceededError"
          )
            return {
              error:
                "Espace de stockage insuffisant pour restaurer cet ouvrage.",
            };
          return { error: "Impossible de restaurer cet ouvrage." };
        }
        onLibraryChanged?.();
        return `Ouvrage « ${snapshot.book.title} » restauré.`;
      },
      invalidArchiveMessage,
    );
  });
  file.addEventListener("change", updateControls);
  for (const feedback of [library, settings])
    feedback.cancel.addEventListener("click", () => {
      if (operation?.feedback !== feedback) return;
      operation.controller.abort();
      updateControls();
    });
  updateControls();

  return {
    exportEdition,
    remove,
    get busy() {
      return isBusy();
    },
    async settleForUpdate() {
      frozen = true;
      operation?.controller.abort();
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
