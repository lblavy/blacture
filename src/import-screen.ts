import type { ReadingMode } from "./domain/progress";
import type { ImportedBook } from "./import";
import { runImport, type ImportJobStage } from "./import-job";
import { progressLabel, type ResumeKind } from "./reader/progress-session";
import { setStatusMessage } from "./status-message";
import {
  listBooks,
  replaceEdition,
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
  resume: (entry: CatalogEntry, kind: ResumeKind) => Promise<void>;
  setBookMode: (entry: CatalogEntry, mode: ReadingMode) => Promise<void>;
  changed?: (hasBooks: boolean) => void;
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
const importCompleteMessage = "Import terminé.";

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

function replacementMessage({
  replaced,
  omitted,
}: {
  replaced: boolean;
  omitted: number;
}) {
  if (!replaced) return "Cette édition est déjà à jour.";
  const completed =
    "Ouvrage remplacé. L’édition précédente est disponible dans le menu de l’ouvrage.";
  if (omitted === 1)
    return `${completed} 1 élément du suivi reste dans la sauvegarde.`;
  if (omitted > 1)
    return `${completed} ${omitted} éléments du suivi restent dans la sauvegarde.`;
  return completed;
}

function confirmReplacement(entry: CatalogEntry) {
  const previous = entry.hasPreviousEdition
    ? "\n\nLa sauvegarde précédente sera remplacée. Exporte-la d’abord si tu veux la conserver."
    : "";
  return window.confirm(
    `Remplacer l’édition de « ${entry.title} » ? L’édition actuelle sera conservée et pourra être exportée depuis le menu de l’ouvrage.${previous}`,
  );
}

function latestConsultedBook(entries: readonly CatalogEntry[]) {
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
  services = { runImport, listBooks, saveEdition, replaceEdition },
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
  const bookSurfaces = [latestReading, catalog];
  let active: AbortController | undefined;
  let importing = Promise.resolve();
  let progressChange: Promise<void> | undefined;
  let updating = false;
  let importFailed = false;
  let selection: { replacement: CatalogEntry | undefined } | undefined;

  function importUnavailable() {
    return Boolean(active) || updating || actions.backup?.busy === true;
  }

  function chooseFile(replacement?: CatalogEntry) {
    if (importUnavailable()) return;
    selection = { replacement };
    file.value = "";
    file.click();
  }

  function bookButton(entry: CatalogEntry, label: string, kind?: ResumeKind) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.bookKey = entry.key;
    button.dataset.bookAction = kind ?? "open";
    button.addEventListener("click", () => {
      const importBeforeOpening = importing;
      const opened = kind ? actions.resume(entry, kind) : actions.open(entry);
      void opened.then(
        () => {
          if (
            importBeforeOpening === importing &&
            diagnostics.hidden &&
            status.textContent === importCompleteMessage
          )
            setStatusMessage(status, "");
        },
        (error: unknown) => {
          setStatusMessage(
            status,
            kind && error instanceof Error
              ? error.message
              : "Impossible d’ouvrir cet ouvrage.",
            true,
          );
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
    heading.append(bookButton(entry, entry.title), state);
    item.append(heading);
    if (entry.progress?.hasLast) item.append(resumeActions(entry));
    item.append(bookActions(entry));
    return item;
  }

  function resumeActions(entry: CatalogEntry, recent = false) {
    const group = document.createElement("div");
    group.className = recent ? "recent-reading-actions" : "catalog-resume";
    const resume = bookButton(
      entry,
      recent ? "Reprendre" : "Dernière consultation",
      "last",
    );
    if (recent) {
      resume.className = "recent-reading-resume";
      resume.setAttribute("aria-label", "Reprendre la dernière consultation");
    }
    group.append(resume);
    const state = entry.progress?.status;
    if (state !== "complete" && state !== "empty")
      group.append(bookButton(entry, "Continuer ma progression", "progress"));
    return group;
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
    addAction("replace", "Remplacer l’édition", () => chooseFile(entry));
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
        addAction("remove", "Retirer de cet appareil", () =>
          backup.remove(entry),
        );
      }
    }
  }

  function renderLatestReading(entry: CatalogEntry | undefined) {
    latestReading.hidden = !entry;
    if (!entry?.progress) {
      latestReading.replaceChildren();
      return;
    }
    const caption = document.createElement("h3");
    caption.id = "latest-reading-heading";
    caption.className = "recent-reading-caption";
    caption.textContent = "Dernière consultation";
    const title = bookButton(entry, entry.title);
    title.className = "recent-reading-title";
    const status = document.createElement("p");
    status.className = "recent-reading-progress";
    status.textContent = progressLabel(entry.progress);
    latestReading.replaceChildren(
      caption,
      title,
      status,
      resumeActions(entry, true),
      bookActions(entry, true),
    );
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

  async function persistMarkdown(
    source: File,
    target: CatalogEntry | undefined,
    signal: AbortSignal,
  ) {
    const start = performance.now();
    const book = await services.runImport(source, signal, (stage, percent) => {
      if (signal.aborted) return;
      const label = stageText[stage];
      if (status.textContent !== label) performance.mark(`import-${stage}`);
      showProgress(label, percent);
    });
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
    showProgress("Enregistrement local…");
    const writeStart = performance.now();
    let result = importCompleteMessage;
    let replaced: { from: string; to: string } | undefined;
    if (target) {
      const publication = await services.replaceEdition(
        target.key,
        book,
        signal,
      );
      result = replacementMessage(publication);
      replaced = { from: target.key, to: publication.key };
    } else {
      await services.saveEdition(book, signal);
    }
    performance.measure("import-write", { start: writeStart });
    form.reset();
    progressDisplay.hidden = true;
    setStatusMessage(status, result);
    await refreshCatalog(replaced).catch(() => {
      setStatusMessage(
        status,
        "Import enregistré. Impossible de rafraîchir le catalogue.",
        true,
      );
    });
    performance.measure("import-total", { start });
  }

  submit.addEventListener("click", () => chooseFile());
  file.addEventListener("cancel", () => {
    selection = undefined;
  });
  file.addEventListener("change", () => {
    const intent = selection;
    selection = undefined;
    const selected = file.files?.item(0);
    if (!intent || !selected || importUnavailable()) return;
    const target = intent.replacement;
    if (target && !confirmReplacement(target)) return;
    const restoreImporter = !target && document.activeElement === submit;
    const controller = new AbortController();
    active = controller;
    importFailed = false;
    updateControls();
    showDiagnostics(diagnostics, []);
    showProgress("Préparation de l’import…");
    importing = persistMarkdown(selected, target, controller.signal)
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
      selection = undefined;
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
