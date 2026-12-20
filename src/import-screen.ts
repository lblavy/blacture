import type { ReadingMode } from "./domain/progress";
import {
  mountFolderShelf,
  type FolderControls,
  type FolderShelfView,
} from "./folder-shelf";
import { chooseEdition } from "./import/edition-selection";
import { publicationFormat } from "./format-import/publication";
import { readingFeedback } from "./import/feedback";
import {
  importCompleteMessage,
  publishImport,
  type ImportCandidate,
  type PublicationOutcome,
} from "./import/publication";
import {
  runImport,
  type ImportFeedback,
  type ImportJobStage,
} from "./import-job";
import { progressLabel } from "./reader/progress-session";
import { remainingTime } from "./reader/reading-time";
import { setStatusMessage } from "./status-message";
import {
  backfillCatalogReadingTime,
  listBooks,
  matchesEditionRender,
  mergeBookBackup,
  readProgress,
  replaceEdition,
  replaceWithBookBackup,
  restoreBookBackup,
  saveEdition,
  type CatalogEntry,
  type CatalogProgress,
} from "./storage";

interface ImportControls {
  form: HTMLFormElement;
  file: HTMLInputElement;
  submit: HTMLButtonElement;
  cancel: HTMLButtonElement;
  status: HTMLElement;
  diagnostics: HTMLElement;
  catalog: HTMLElement;
  empty: HTMLElement;
  latestReading: HTMLElement;
  folders?: FolderControls;
}

interface LibraryActions {
  allowImport?: boolean;
  open: (entry: CatalogEntry) => Promise<void>;
  setBookMode: (entry: CatalogEntry, mode: ReadingMode) => Promise<void>;
  changed?: (hasBooks: boolean) => void;
  busyChanged?: (busy: boolean) => void;
  imported?: () => void;
  organized?: () => void;
  backup?: {
    readonly busy: boolean;
    exportEdition: (entry: CatalogEntry, previous?: boolean) => void;
    remove: (entry: CatalogEntry) => void;
  };
}

const stageText: Record<ImportJobStage, string> = {
  read: "Lecture du fichier…",
  parse: "Analyse du Markdown…",
  resources: "Extraction des images…",
  assemble: "Préparation de l’ouvrage…",
};
const backupExtension = /\.blacture$/iu;

const importServices = {
  runImport,
  listBooks,
  backfillCatalogReadingTime,
  matchesEditionRender,
  readProgress,
  saveEdition,
  replaceEdition,
  restoreBookBackup,
  mergeBookBackup,
  replaceWithBookBackup,
  async isLibraryArchive(file: File, signal: AbortSignal) {
    const { isLibraryArchive } = await import("./backup/library-archive");
    return isLibraryArchive(file, signal);
  },
  async decodeArchive(file: File, signal: AbortSignal) {
    const { decodeBookArchive } = await import("./backup/book-archive");
    return decodeBookArchive(file, signal);
  },
};

function catalogProgressLabel(progress?: CatalogProgress) {
  const label = progressLabel(progress ?? { status: "unstarted", percent: 0 });
  const duration =
    progress?.status === "partial"
      ? remainingTime(progress.remainingWeight ?? 0)
      : "";
  return duration ? `${label} · ${duration}` : label;
}

function showDiagnostics(target: HTMLElement, messages: readonly string[]) {
  target.replaceChildren();
  target.hidden = messages.length === 0;
  for (const message of messages) {
    const item = document.createElement("li");
    item.textContent = message;
    target.append(item);
  }
}

function importErrorMessage(error: unknown) {
  if (error instanceof DOMException && error.name === "QuotaExceededError")
    return "Espace de stockage insuffisant pour terminer l’import.";
  return error instanceof Error ? error.message : "Import impossible.";
}

function libraryBackupMessage(restored: number, skipped: number) {
  const books = restored === 1 ? "ouvrage" : "ouvrages";
  const ignored = skipped === 1 ? "ignoré" : "ignorés";
  const summary = `Bibliothèque restaurée · ${restored} ${books}`;
  return skipped ? `${summary} · ${skipped} ${ignored}.` : `${summary}.`;
}

function importOutcomeMessage(
  message: string | undefined,
  hasConversionWarnings: boolean,
) {
  if (message === importCompleteMessage && hasConversionWarnings)
    return "Import terminé avec avertissements.";
  return message ?? "Import annulé.";
}

function latestConsultedBook(entries: readonly CatalogEntry[]) {
  const shared = entries.reduce<CatalogEntry | undefined>((latest, entry) => {
    if (entry.consultedAt === undefined) return latest;
    if (
      latest?.consultedAt === undefined ||
      entry.consultedAt > latest.consultedAt ||
      (entry.consultedAt === latest.consultedAt && entry.key > latest.key)
    )
      return entry;
    return latest;
  }, undefined);
  if (shared) return shared;
  const resumable = entries.filter(({ progress }) => progress?.hasLast);
  return (
    resumable.reduce<CatalogEntry | undefined>((recent, entry) => {
      const order = entry.localConsultationOrder ?? 0;
      return order > (recent?.localConsultationOrder ?? 0) ? entry : recent;
    }, undefined) ?? (resumable.length === 1 ? resumable[0] : undefined)
  );
}

export function startImportScreen(
  controls: ImportControls,
  actions: LibraryActions,
  services = importServices,
) {
  const {
    form,
    file,
    submit,
    cancel,
    status,
    diagnostics,
    catalog,
    empty,
    latestReading,
  } = controls;
  diagnostics.setAttribute("aria-live", "polite");
  const progressDisplay = status.parentElement!.querySelector<HTMLElement>(
    "#import-progress-display",
  )!;
  const progress =
    progressDisplay.querySelector<HTMLProgressElement>("#import-progress")!;
  const percentText =
    progressDisplay.querySelector<HTMLElement>("#import-percent")!;
  const choiceDialog = document.querySelector<HTMLDialogElement>(
    "#import-choice-dialog",
  )!;
  const allowImport = actions.allowImport !== false;
  const bookSurfaces = [latestReading, catalog];
  let active: AbortController | undefined;
  let importing = Promise.resolve();
  let progressChange: Promise<void> | undefined;
  let updating = false;
  let importFailed = false;
  let pickerOpen = false;
  let catalogRead = 0;
  const pendingReadingTimes = new Map<string, HTMLElement>();
  const folders =
    controls.folders &&
    mountFolderShelf(controls.folders, refresh, actions.organized ?? refresh);

  function importUnavailable() {
    return Boolean(active) || updating || actions.backup?.busy === true;
  }

  function chooseFile() {
    if (importUnavailable()) return;
    pickerOpen = true;
    file.value = "";
    file.click();
  }

  function bookButton(entry: CatalogEntry) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = entry.title;
    button.dataset.bookKey = entry.key;
    button.dataset.bookAction = "open";
    button.addEventListener("click", () => {
      const importBeforeOpening = importing;
      void actions.open(entry).then(
        () => {
          if (
            importBeforeOpening === importing &&
            diagnostics.hidden &&
            status.textContent === importCompleteMessage
          )
            setStatusMessage(status, "");
        },
        () => {
          setStatusMessage(status, "Impossible d’ouvrir cet ouvrage.", true);
        },
      );
    });
    return button;
  }

  function bookItem(entry: CatalogEntry) {
    const item = document.createElement("li");
    const heading = document.createElement("div");
    heading.className = "catalog-entry";
    const state = document.createElement("small");
    state.className = "catalog-progress";
    showBookProgress(state, entry);
    heading.append(bookButton(entry), state);
    item.append(heading, bookActions(entry));
    return item;
  }

  function showBookProgress(
    label: HTMLElement,
    { key, progress }: CatalogEntry,
  ) {
    label.textContent = catalogProgressLabel(progress);
    if (
      progress?.status === "partial" &&
      progress.remainingWeight === undefined
    )
      pendingReadingTimes.set(key, label);
  }

  async function fillVisibleReadingTimes(request: number) {
    for (const [key, label] of pendingReadingTimes) {
      if (request !== catalogRead) return;
      const progress = await services
        .backfillCatalogReadingTime(key)
        .catch(() => undefined);
      if (request === catalogRead && progress?.remainingWeight !== undefined)
        label.textContent = catalogProgressLabel(progress);
    }
  }

  function changeBookMode(entry: CatalogEntry, mode: ReadingMode) {
    if (progressChange || importUnavailable()) return;
    if (
      mode === "unread" &&
      !window.confirm(
        `Remettre à zéro toute la progression de « ${entry.title} » ?`,
      )
    )
      return;
    setStatusMessage(status, "");
    progressChange = actions
      .setBookMode(entry, mode)
      .then(() => refreshCatalog())
      .finally(() => {
        progressChange = undefined;
        updateControls();
      });
    updateControls();
    void progressChange.catch(() =>
      setStatusMessage(
        status,
        "Impossible d’enregistrer la progression de cet ouvrage.",
        true,
      ),
    );
  }

  function bookActions(entry: CatalogEntry, recent = false) {
    const details = document.createElement("details");
    details.className = "catalog-actions";
    details.setAttribute("name", "catalog-book-actions");
    const summary = document.createElement("summary");
    summary.textContent = "⋯";
    const label = `Actions pour ${entry.title}`;
    summary.setAttribute(
      "aria-label",
      recent ? `${label} (dernière consultation)` : label,
    );
    summary.dataset.bookKey = entry.key;
    summary.dataset.bookAction = "actions";
    const menu = document.createElement("div");
    menu.className = "catalog-menu";
    function close() {
      details.open = false;
      summary.focus();
    }
    function addAction(action: string, label: string, run: () => void) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.dataset.bookKey = entry.key;
      button.dataset.bookAction = action;
      button.addEventListener("click", () => {
        close();
        run();
      });
      menu.append(button);
      return button;
    }
    details.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && details.open) close();
    });
    details.addEventListener("focusout", ({ relatedTarget }) => {
      if (relatedTarget instanceof Node && !details.contains(relatedTarget))
        details.open = false;
    });
    addReadingActions();
    if (folders)
      addAction("move", "Déplacer dans un dossier", () =>
        folders.moveBook(entry),
      );
    addBackupActions();
    details.append(summary, menu);
    return details;

    function addReadingActions() {
      const state = entry.progress?.status;
      if (state === "empty") return;
      if (state !== "complete")
        addAction("mark-read", "Marquer comme lu", () =>
          changeBookMode(entry, "read"),
        );
      if (state === "partial" || state === "complete")
        addAction("mark-unread", "Marquer comme non lu", () =>
          changeBookMode(entry, "unread"),
        );
      const legacy = addAction(
        "automatic-progress",
        "Revenir au suivi automatique",
        () => changeBookMode(entry, "auto"),
      );
      legacy.hidden = true;
      details.addEventListener("toggle", () => {
        if (!details.open) return;
        void services.readProgress(entry.key).then(
          ({ modes }) => {
            legacy.hidden = !Object.values(modes).some(
              (mode) => mode === "read" || mode === "unread",
            );
          },
          () => {
            legacy.hidden = true;
          },
        );
      });
    }

    function addBackupActions() {
      const { backup } = actions;
      if (backup) {
        addAction("export", "Exporter la sauvegarde", () =>
          backup.exportEdition(entry),
        );
        if (entry.hasPreviousEdition)
          addAction("export-previous", "Exporter l’édition précédente", () =>
            backup.exportEdition(entry, true),
          );
        addAction("remove", "Supprimer sur tous mes appareils", () =>
          backup.remove(entry),
        );
      }
    }
  }

  function renderLatestReading(entry: CatalogEntry | undefined) {
    latestReading.hidden = !entry;
    if (!entry) {
      latestReading.replaceChildren();
      return;
    }
    const caption = document.createElement("h3");
    caption.id = "latest-reading-heading";
    caption.className = "recent-reading-caption";
    caption.textContent = "Dernière consultation";
    const title = bookButton(entry);
    title.className = "recent-reading-title";
    const status = document.createElement("p");
    status.className = "recent-reading-progress";
    showBookProgress(status, entry);
    const heading = document.createElement("div");
    heading.className = "catalog-entry";
    heading.append(title, status);
    latestReading.replaceChildren(caption, heading, bookActions(entry, true));
  }

  function bookControls(key: string) {
    return bookSurfaces.flatMap((surface) =>
      Array.from(
        surface.querySelectorAll<HTMLElement>("[data-book-key]"),
      ).filter((element) => element.dataset.bookKey === key),
    );
  }

  function restoreBookFocus(
    key: string,
    action: string | undefined,
    fromMenu: boolean,
  ) {
    const candidates = bookControls(key);
    const sameAction = candidates.find(
      (element) => element.dataset.bookAction === action,
    );
    const menuToggle = fromMenu
      ? candidates.find((element) => element.dataset.bookAction === "actions")
      : undefined;
    (sameAction ?? menuToggle ?? candidates[0] ?? submit).focus({
      preventScroll: true,
    });
  }

  function openBookMenu(key: string) {
    const toggle = bookControls(key).find(
      (element) => element.dataset.bookAction === "actions",
    );
    const details = toggle?.parentElement;
    if (details instanceof HTMLDetailsElement) details.open = true;
  }

  function bookFocus() {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement)) return;
    const { bookKey, bookAction } = focused.dataset;
    if (!bookKey || !bookSurfaces.some((surface) => surface.contains(focused)))
      return;
    return {
      bookKey,
      bookAction,
      fromMenu: focused.closest(".catalog-menu") !== null,
    };
  }

  async function refreshCatalog(replaced?: { from: string; to: string }) {
    const start = performance.now();
    const request = ++catalogRead;
    const [entries, organization] = await Promise.all([
      services.listBooks(),
      folders?.read(),
    ]);
    if (request !== catalogRead) return;
    const openBookKey = bookSurfaces
      .map((surface) =>
        surface.querySelector<HTMLElement>(".catalog-actions[open] > summary"),
      )
      .find((toggle) => toggle !== null)?.dataset.bookKey;
    const previous = bookFocus();
    const shelf = organization
      ? folders?.render(organization, entries)
      : undefined;
    renderCatalog(entries, shelf);
    updateControls();
    if (openBookKey) openBookMenu(openBookKey);
    if (previous) restoreCatalogFocus(previous, replaced);
    performance.measure("catalog-open", { start });
    actions.changed?.(entries.length > 0);
    void fillVisibleReadingTimes(request);
  }

  function restoreCatalogFocus(
    previous: NonNullable<ReturnType<typeof bookFocus>>,
    replaced?: { from: string; to: string },
  ) {
    const key =
      replaced?.from === previous.bookKey ? replaced.to : previous.bookKey;
    restoreBookFocus(key, previous.bookAction, previous.fromMenu);
  }

  function renderCatalog(entries: CatalogEntry[], shelf?: FolderShelfView) {
    pendingReadingTimes.clear();
    const recent =
      shelf?.atRoot === false ? undefined : latestConsultedBook(entries);
    const visible = (shelf?.books ?? entries).filter(
      ({ key }) => key !== recent?.key,
    );
    const rows = shelf?.rows ?? [];
    catalog.replaceChildren(...rows, ...visible.map(bookItem));
    renderLatestReading(recent);
    empty.hidden = entries.length > 0 || rows.length > 0;
  }

  function updateControls() {
    const busy = Boolean(active);
    actions.busyChanged?.(busy || updating || Boolean(progressChange));
    const unavailable = importUnavailable();
    submit.disabled = !allowImport || unavailable;
    file.disabled = submit.disabled;
    for (const surface of bookSurfaces) {
      for (const button of surface.querySelectorAll<HTMLButtonElement>(
        ".catalog-menu button",
      )) {
        button.disabled = unavailable || Boolean(progressChange);
      }
    }
    cancel.hidden = !busy;
    catalog.inert = updating;
    latestReading.inert = updating;
  }

  function showProgress(label: string, percent?: number) {
    setStatusMessage(status, label);
    if (percent === undefined) progress.removeAttribute("value");
    else progress.value = percent;
    percentText.textContent = percent === undefined ? "" : `${percent} %`;
    progressDisplay.hidden = false;
  }

  async function readImport(
    source: File,
    signal: AbortSignal,
  ): Promise<{
    candidate: ImportCandidate;
    importFeedback?: ImportFeedback;
  }> {
    if (backupExtension.test(source.name)) {
      showProgress("Vérification de la sauvegarde…");
      try {
        const archive = await services.decodeArchive(source, signal);
        return { candidate: { book: archive.book, archive } };
      } catch {
        signal.throwIfAborted();
        throw new Error("Cette sauvegarde est invalide ou incomplète.");
      }
    }
    const format = publicationFormat(source.name);
    const { importFeedback, ...book } = await services.runImport(
      source,
      signal,
      (stage, percent) => {
        if (signal.aborted) return;
        const label =
          stage === "parse" && format && format !== "Markdown"
            ? `Conversion du ${format}…`
            : stageText[stage];
        if (status.textContent !== label) performance.mark(`import-${stage}`);
        showProgress(label, percent);
      },
    );
    return {
      candidate: { book },
      ...(importFeedback ? { importFeedback } : {}),
    };
  }

  async function persistFile(source: File, signal: AbortSignal) {
    if (
      backupExtension.test(source.name) &&
      (await services.isLibraryArchive(source, signal))
    ) {
      await persistLibraryFile(source, signal);
      return;
    }
    const start = performance.now();
    const format = publicationFormat(source.name);
    const { candidate, importFeedback } = await readImport(source, signal);
    const { book } = candidate;
    performance.measure("import-analysis", { start });
    const {
      errors: [blocking, ...otherErrors],
      warnings,
    } = readingFeedback(book.diagnostics, importFeedback, format);
    if (blocking) {
      importFailed = true;
      showDiagnostics(diagnostics, otherErrors);
      setStatusMessage(status, `Import arrêté. ${blocking}`, true);
      return;
    }
    let writeStart: number | undefined;
    const outcome = await publishImport(
      candidate,
      {
        choose(candidates) {
          if (updating) return Promise.resolve({ kind: "cancel" });
          progressDisplay.hidden = true;
          return chooseEdition(choiceDialog, book, candidates, signal);
        },
        writing() {
          writeStart = performance.now();
          showProgress("Enregistrement local…");
        },
      },
      services,
      signal,
    );
    if (writeStart !== undefined)
      performance.measure("import-write", { start: writeStart });
    await finishImport(
      outcome,
      warnings,
      format !== undefined && format !== "Markdown",
    );
    performance.measure("import-total", { start });
  }

  async function persistLibraryFile(source: File, signal: AbortSignal) {
    showProgress("Vérification de la sauvegarde de la bibliothèque…");
    const { restoreLibraryBackup } = await import("./backup/library-backup");
    let changed = false;
    const notices: string[] = [];
    try {
      const { restored, skipped } = await restoreLibraryBackup(
        source,
        {
          checking(done, total) {
            showProgress(
              "Vérification de la sauvegarde de la bibliothèque…",
              Math.floor((done / total) * 100),
            );
          },
          writing(done, total) {
            showProgress(
              "Restauration de la bibliothèque…",
              Math.floor((done / total) * 100),
            );
          },
          choose(book, candidates) {
            if (updating) return Promise.resolve({ kind: "cancel" });
            progressDisplay.hidden = true;
            return chooseEdition(
              choiceDialog,
              book,
              candidates,
              signal,
              "Ignorer cet ouvrage",
            );
          },
          changed() {
            changed = true;
          },
          replaced(title, message) {
            notices.push(`« ${title} » — ${message}`);
          },
        },
        signal,
      );
      await finishImport(
        { message: libraryBackupMessage(restored, skipped), changed },
        notices,
        false,
      );
    } catch (error) {
      if (!changed) throw error;
      actions.imported?.();
      await refreshCatalog().catch(refresh);
      showDiagnostics(diagnostics, notices);
      const kept = "Les ouvrages déjà restaurés sont conservés.";
      if (signal.aborted)
        setStatusMessage(status, `Restauration interrompue. ${kept}`);
      else
        throw new Error(`${importErrorMessage(error)} ${kept}`, {
          cause: error,
        });
    }
  }

  async function finishImport(
    outcome: PublicationOutcome | undefined,
    warnings: readonly string[],
    converted: boolean,
  ) {
    form.reset();
    progressDisplay.hidden = true;
    setStatusMessage(
      status,
      importOutcomeMessage(outcome?.message, converted && warnings.length > 0),
    );
    if (outcome?.changed) showDiagnostics(diagnostics, warnings);
    if (outcome?.open) await actions.open(outcome.open);
    if (!outcome?.changed) return;
    actions.imported?.();
    await refreshCatalog(outcome.replaced).catch(() => {
      setStatusMessage(
        status,
        "Import enregistré. Impossible de rafraîchir le catalogue.",
        true,
      );
    });
  }

  if (allowImport) {
    submit.addEventListener("click", chooseFile);
    file.addEventListener("change", importSelection);
  } else {
    form.hidden = true;
    submit.disabled = true;
    file.disabled = true;
  }
  file.addEventListener("cancel", () => {
    pickerOpen = false;
  });
  function importSelection() {
    const wasOpen = pickerOpen;
    pickerOpen = false;
    const selected = file.files?.item(0);
    if (!wasOpen || !selected || importUnavailable()) return;
    const restoreImporter = document.activeElement === submit;
    const controller = new AbortController();
    active = controller;
    importFailed = false;
    updateControls();
    showDiagnostics(diagnostics, []);
    showProgress("Préparation de l’import…");
    importing = persistFile(selected, controller.signal)
      .catch((error: unknown) => {
        importFailed = !controller.signal.aborted;
        setStatusMessage(
          status,
          controller.signal.aborted
            ? "Import annulé."
            : importErrorMessage(error),
          !controller.signal.aborted,
        );
      })
      .finally(() => {
        progressDisplay.hidden = true;
        active = undefined;
        updateControls();
        if (
          restoreImporter &&
          !submit.disabled &&
          document.activeElement === document.body
        ) {
          submit.focus({ preventScroll: true });
        }
      });
  }

  cancel.addEventListener("click", () => active?.abort());
  function refresh() {
    void refreshCatalog().catch(() => {
      setStatusMessage(status, "Impossible de lire le catalogue local.", true);
    });
  }
  refresh();
  return {
    refresh,
    refreshControls: updateControls,
    async prepareUpdate() {
      const waitingForImport = Boolean(active);
      updating = true;
      pickerOpen = false;
      if (choiceDialog.open) active?.abort();
      updateControls();
      await Promise.all([importing, progressChange, folders?.prepareUpdate()]);
      if (waitingForImport && importFailed)
        throw new Error("L’import en cours a échoué.");
    },
    resumeAfterUpdate() {
      updating = false;
      folders?.resumeAfterUpdate();
      updateControls();
    },
  };
}
