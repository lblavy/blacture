import type { ReadingMode } from "./domain/progress";
import type { ImportedBook } from "./import";
import { chooseEdition } from "./import/edition-selection";
import {
  importCompleteMessage,
  publishImport,
  type ImportCandidate,
  type PublicationOutcome,
} from "./import/publication";
import { runImport, type ImportJobStage } from "./import-job";
import { progressLabel } from "./reader/progress-session";
import { setStatusMessage } from "./status-message";
import {
  listBooks,
  mergeBookBackup,
  replaceEdition,
  replaceWithBookBackup,
  restoreBookBackup,
  saveEdition,
  type CatalogEntry,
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
}

interface LibraryActions {
  open: (entry: CatalogEntry) => Promise<void>;
  setBookMode: (entry: CatalogEntry, mode: ReadingMode) => Promise<void>;
  changed?: (hasBooks: boolean) => void;
  imported?: () => void;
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
  saveEdition,
  replaceEdition,
  restoreBookBackup,
  mergeBookBackup,
  replaceWithBookBackup,
  async decodeArchive(file: File, signal: AbortSignal) {
    const { decodeBookArchive } = await import("./backup/book-archive");
    return decodeBookArchive(file, signal);
  },
};

const diagnosticText = new Map([
  ["duplicate-anchor", "Identifiant d’ancre en double"],
  ["unresolved-anchor", "Destination interne introuvable"],
  ["empty-document", "Document sans contenu importable"],
  ["missing-resource", "Image absente ou non prise en charge"],
  ["presentation-simplified", "Mise en forme simplifiée"],
  ["unsupported-heading-attribute", "Attribut de titre non pris en charge"],
  ["unmatched-container-marker", "Délimiteur de conteneur sans paire"],
  ["unsupported-container-marker", "Syntaxe de conteneur non prise en charge"],
  ["unsupported-attribute", "Attribut non pris en charge"],
  ["unsupported-link", "Lien non pris en charge"],
  ["unsupported-markup", "Balise non prise en charge"],
  ["unsafe-markup", "Contenu actif écarté"],
]);

function showDiagnostics(
  target: HTMLElement,
  diagnostics: ImportedBook["diagnostics"],
) {
  target.replaceChildren();
  target.hidden = diagnostics.length === 0;
  for (const { code, severity, count } of diagnostics) {
    const item = document.createElement("li");
    const label = severity === "error" ? "Bloquant" : "Avertissement";
    item.textContent = `${label} · ${diagnosticText.get(code) ?? code} (${count})`;
    target.append(item);
  }
}

function importErrorMessage(error: unknown) {
  if (error instanceof DOMException && error.name === "QuotaExceededError")
    return "Espace de stockage insuffisant pour importer cet ouvrage.";
  return error instanceof Error ? error.message : "Import impossible.";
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
  const progressDisplay = status.parentElement!.querySelector<HTMLElement>(
    "#import-progress-display",
  )!;
  const progress =
    progressDisplay.querySelector<HTMLProgressElement>("#import-progress")!;
  const percentText =
    progressDisplay.querySelector<HTMLElement>("#import-percent")!;
  const replacement = form.querySelector<HTMLButtonElement>("#import-edition")!;
  const choiceDialog = document.querySelector<HTMLDialogElement>(
    "#import-choice-dialog",
  )!;
  const bookSurfaces = [latestReading, catalog];
  let active: AbortController | undefined;
  let importing = Promise.resolve();
  let progressChange: Promise<void> | undefined;
  let updating = false;
  let importFailed = false;
  let pickerTrigger: HTMLButtonElement | undefined;

  function importUnavailable() {
    return Boolean(active) || updating || actions.backup?.busy === true;
  }

  function chooseFile(trigger: HTMLButtonElement) {
    if (importUnavailable()) return;
    pickerTrigger = trigger;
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
    state.textContent = progressLabel(
      entry.progress ?? { status: "unstarted", percent: 0 },
    );
    heading.append(bookButton(entry), state);
    item.append(heading, bookActions(entry));
    return item;
  }

  function changeBookMode(entry: CatalogEntry, mode: ReadingMode) {
    if (progressChange || importUnavailable()) return;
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
    }
    details.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && details.open) close();
    });
    details.addEventListener("focusout", ({ relatedTarget }) => {
      if (relatedTarget instanceof Node && !details.contains(relatedTarget))
        details.open = false;
    });
    addReadingActions();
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
      addAction("automatic-progress", "Revenir au suivi automatique", () =>
        changeBookMode(entry, "auto"),
      );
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
    status.textContent = progressLabel(
      entry.progress ?? { status: "unstarted", percent: 0 },
    );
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
    const entries = await services.listBooks();
    const openBookKey = bookSurfaces
      .map((surface) =>
        surface.querySelector<HTMLElement>(".catalog-actions[open] > summary"),
      )
      .find((toggle) => toggle !== null)?.dataset.bookKey;
    const previous = bookFocus();
    const recent = latestConsultedBook(entries);
    catalog.replaceChildren(
      ...entries.filter(({ key }) => key !== recent?.key).map(bookItem),
    );
    renderLatestReading(recent);
    replacement.hidden = entries.length === 0;
    updateControls();
    empty.hidden = entries.length > 0;
    if (openBookKey) openBookMenu(openBookKey);
    if (previous) {
      const key =
        replaced?.from === previous.bookKey ? replaced.to : previous.bookKey;
      restoreBookFocus(key, previous.bookAction, previous.fromMenu);
    }
    performance.measure("catalog-open", { start });
    actions.changed?.(entries.length > 0);
  }

  function updateControls() {
    const busy = Boolean(active);
    submit.disabled = importUnavailable();
    replacement.disabled = submit.disabled;
    file.disabled = submit.disabled;
    for (const surface of bookSurfaces) {
      for (const button of surface.querySelectorAll<HTMLButtonElement>(
        ".catalog-menu button",
      )) {
        button.disabled = submit.disabled || Boolean(progressChange);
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
  ): Promise<ImportCandidate> {
    if (backupExtension.test(source.name)) {
      showProgress("Vérification de la sauvegarde…");
      try {
        const archive = await services.decodeArchive(source, signal);
        return { book: archive.book, archive };
      } catch {
        signal.throwIfAborted();
        throw new Error("Cette sauvegarde est invalide ou incomplète.");
      }
    }
    const book = await services.runImport(source, signal, (stage, percent) => {
      if (signal.aborted) return;
      const label = stageText[stage];
      if (status.textContent !== label) performance.mark(`import-${stage}`);
      showProgress(label, percent);
    });
    return { book };
  }

  async function persistFile(
    source: File,
    trigger: HTMLButtonElement,
    signal: AbortSignal,
  ) {
    const start = performance.now();
    const candidate = await readImport(source, signal);
    const { book } = candidate;
    showDiagnostics(diagnostics, book.diagnostics);
    performance.measure("import-analysis", { start });
    const blocking = book.diagnostics.find(
      ({ severity }) => severity === "error",
    );
    if (blocking) {
      importFailed = true;
      const reason = diagnosticText.get(blocking.code) ?? blocking.code;
      setStatusMessage(
        status,
        `Import arrêté. ${reason}. Consulte les diagnostics.`,
        true,
      );
      return;
    }
    let writeStart: number | undefined;
    const outcome = await publishImport(
      candidate,
      {
        manualReplacement: trigger === replacement,
        choose(entries, suggested) {
          if (updating) return Promise.resolve({ kind: "cancel" });
          progressDisplay.hidden = true;
          return chooseEdition(choiceDialog, book, entries, suggested, signal);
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
    await finishImport(outcome);
    performance.measure("import-total", { start });
  }

  async function finishImport(outcome: PublicationOutcome | undefined) {
    form.reset();
    progressDisplay.hidden = true;
    setStatusMessage(status, outcome?.message ?? "Import annulé.");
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

  submit.addEventListener("click", () => chooseFile(submit));
  replacement.addEventListener("click", () => chooseFile(replacement));
  file.addEventListener("cancel", () => {
    pickerTrigger = undefined;
  });
  file.addEventListener("change", () => {
    const trigger = pickerTrigger;
    pickerTrigger = undefined;
    const selected = file.files?.item(0);
    if (!trigger || !selected || importUnavailable()) return;
    const restoreImporter = document.activeElement === trigger;
    const controller = new AbortController();
    active = controller;
    importFailed = false;
    updateControls();
    showDiagnostics(diagnostics, []);
    showProgress("Préparation de l’import…");
    importing = persistFile(selected, trigger, controller.signal)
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
          !trigger.disabled &&
          document.activeElement === document.body
        ) {
          trigger.focus({ preventScroll: true });
        }
      });
  });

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
      pickerTrigger = undefined;
      if (choiceDialog.open) active?.abort();
      updateControls();
      await Promise.all([importing, progressChange]);
      if (waitingForImport && importFailed)
        throw new Error("L’import en cours a échoué.");
    },
    resumeAfterUpdate() {
      updating = false;
      updateControls();
    },
  };
}
