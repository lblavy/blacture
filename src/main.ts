import "./styles.css";
import "./reader/bookmark-panel.css";
import "./reader/comparison.css";
import { mountAppearance } from "./appearance";
import { mountBackupPanel } from "./backup/backup-panel";
import { startImportScreen } from "./import-screen";
import { startInstallSupport } from "./install-support";
import { mountLibrarySearchPanel } from "./library-search-panel";
import { mountNotifications } from "./notifications";
import { mountReadingTabs } from "./reading-tabs";
import { startReader } from "./reader";
import { mountReaderChrome } from "./reader/chrome";
import { mountReadingComparison } from "./reader/comparison";
import { mountComparisonBookPicker } from "./reader/comparison-book-picker";
import { isSkimmedEntry, parseReaderRoute } from "./reader/route";
import { localSemanticEmbedder } from "./reader/semantic-model";
import { pruneSemanticIndex } from "./reader/semantic-index";
import { mountReaderSplit } from "./reader/split-pane";
import { setStatusMessage } from "./status-message";
import { startStoragePersistence } from "./storage-persistence";
import {
  changeReadingTabs,
  listBooks,
  readManifest,
  readReadingTabs,
  type CatalogEntry,
} from "./storage";
import type { startDriveController } from "./sync/drive-controller";
import {
  driveSyncActivityLabels,
  resumeProgressLabel,
  type DrivePanelNotice,
} from "./sync/drive-panel";
import { registerOfflineWorker } from "./worker-client";

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Élément absent : ${id}`);
  return node as T;
}

mountAppearance({
  style: element<HTMLSelectElement>("appearance-style"),
  mode: element<HTMLSelectElement>("appearance-mode"),
  decor: element<HTMLSelectElement>("appearance-decor"),
  background: element<HTMLSelectElement>("appearance-reading-background"),
  backgroundOption: element("appearance-reading-background-option"),
  "text-veil": element<HTMLSelectElement>("appearance-text-veil"),
  textVeilOption: element("appearance-text-veil-option"),
});

const settingsDialog = element<HTMLDialogElement>("settings-dialog");
let settingsOpened = false;
function showSettings() {
  if (settingsDialog.open) return;
  if (!settingsOpened) {
    const drivePanel = element<HTMLDetailsElement>("drive-panel");
    if (!drivePanel.hidden) drivePanel.open = true;
    settingsOpened = true;
  }
  settingsDialog.showModal();
  drive?.refreshOrganization();
}
element("library-settings").addEventListener("click", showSettings);

const notificationPanel = element<HTMLDetailsElement>("notifications");
const notificationToggle = element("notifications-toggle");
function focusCurrentView() {
  element(
    element("reader").hidden ? "library-settings" : "reading-library-tab",
  ).focus({
    preventScroll: true,
  });
}
const notifications = mountNotifications(
  notificationPanel,
  notificationToggle,
  element("notification-count"),
  element("notification-list"),
  element("notification-announcement"),
  focusCurrentView,
);
notifications.watchErrors([
  [element("offline-status"), "Mode hors ligne et mises à jour"],
  [element("install-status"), "Installation"],
  [element("import-status"), "Import et bibliothèque"],
  [element("reader-status"), "Lecture"],
  [element("reader-progress-error"), "Progression de lecture"],
  [element("reader-bookmark-status"), "Signets"],
  [element("book-backup-status"), "Gestion de l’ouvrage"],
  [element("library-backup-status"), "Sauvegarde de la bibliothèque"],
]);

const isDemo = import.meta.env.MODE === "demo";
const persistence =
  import.meta.env.PROD && !isDemo
    ? startStoragePersistence(element("persistence-status"), (notice) => {
        notifications.set(
          "storage-persistence",
          notice
            ? {
                title: "Stockage local",
                message: notice.message,
                action: {
                  id: "retry-persistence",
                  label: notice.busy ? "Demande en cours…" : "Réessayer",
                  run: notice.retry,
                  disabled: notice.busy === true,
                },
              }
            : undefined,
        );
      })
    : undefined;

let drive: ReturnType<typeof startDriveController> | undefined;
const libraryUpdates =
  typeof BroadcastChannel === "function"
    ? new BroadcastChannel(
        isDemo ? "blacture-demo-updates" : "blacture-library-updates",
      )
    : undefined;
const backup = mountBackupPanel(
  {
    status: element("book-backup-status"),
    cancel: element<HTMLButtonElement>("book-backup-cancel"),
  },
  () => {
    catalog.refresh();
    announceLibraryChange();
  },
  () => catalog.refreshControls(),
  {
    status: element("library-backup-status"),
    cancel: element<HTMLButtonElement>("library-backup-cancel"),
    button: element<HTMLButtonElement>("library-backup-export"),
    settleReading: () => reader.settleReading(),
  },
);
let driveLoading:
  Promise<ReturnType<typeof startDriveController> | undefined> | undefined;

const catalog = startImportScreen(
  {
    form: element<HTMLFormElement>("import-form"),
    file: element<HTMLInputElement>("markdown-file"),
    submit: element<HTMLButtonElement>("import-submit"),
    cancel: element<HTMLButtonElement>("import-cancel"),
    status: element("import-status"),
    diagnostics: element("import-diagnostics"),
    catalog: element("catalog"),
    empty: element("catalog-empty"),
    latestReading: element("latest-reading"),
    folders: {
      create: element<HTMLButtonElement>("folder-create"),
      path: element("folder-path"),
      dialog: element<HTMLDialogElement>("folder-dialog"),
    },
  },
  {
    allowImport: !isDemo,
    open: (entry) => tabs?.open(entry) ?? reader.open(entry),
    setBookMode: (entry, mode) => reader.setBookMode(entry, mode),
    ...(isDemo ? {} : { backup }),
    busyChanged: backup.setImportBusy,
    imported: announceLibraryChange,
    organized: () => {
      refreshLibraryViews();
      drive?.progressChanged();
      announceLibraryChange();
    },
    changed: (hasBooks) => {
      void drive?.refreshLocal();
      void tabs?.refresh();
      persistence?.libraryChanged(hasBooks);
      void cleanSemanticIndex();
    },
  },
);

const contents = element("fragment-preview");
const readerPanel = element("reader");
const readerToolbar = element("reader-toolbar");
const siteHeader = element("site-header");
const tabList = element<HTMLUListElement>("reading-tab-list");
const readerLayout = element("reader-layout");
const splitter = element("reader-split");
const outlinePanel = element<HTMLDetailsElement>("reader-toc-panel");
const bookmarkPanel = element<HTMLDetailsElement>("reader-bookmarks");
const searchPanel = element<HTMLDetailsElement>("reader-search");
mountReaderChrome({
  toolbar: readerToolbar,
  layout: readerLayout,
  outline: outlinePanel,
  outlineToggle: element<HTMLButtonElement>("reader-outline-toggle"),
  settings: element<HTMLDetailsElement>("reader-settings"),
  bookmarks: bookmarkPanel,
  search: searchPanel,
  comparisonLayout: element<HTMLDetailsElement>("reader-comparison-layout"),
  splitter,
  notifications: notificationPanel,
  tabs: tabList,
});
mountReaderSplit({
  viewport: document.body,
  layout: readerLayout,
  handle: splitter,
  siteHeader,
});
const initialRoute = parseReaderRoute(window.location.hash);
const navigation = performance.getEntriesByType("navigation")[0] as
  PerformanceNavigationTiming | undefined;
const reloadedBook =
  navigation?.type === "reload" &&
  initialRoute &&
  (!isSkimmedEntry(history.state, initialRoute.book) ||
    history.state?.blactureCompare === initialRoute.book)
    ? initialRoute.book
    : undefined;
const comparisonLifecycle: {
  current?: ReturnType<typeof mountReadingComparison>;
  picker?: ReturnType<typeof mountComparisonBookPicker>;
} = {};
const reader = startReader(
  {
    library: element("library"),
    libraryHeading: element("library-title"),
    panel: readerPanel,
    heading: element("reader-title"),
    contents,
    outline: element("reader-toc"),
    outlinePanel,
    preferences: {
      fontSize: element<HTMLInputElement>("reader-font-size"),
      fontFamily: element<HTMLSelectElement>("reader-font-family"),
      textWidth: element<HTMLSelectElement>("reader-text-width"),
      lineSpacing: element<HTMLSelectElement>("reader-line-spacing"),
      widthSetting: element("reader-width-setting"),
      column: element("reader-column"),
      sheet: element("reader-sheet"),
    },
    previous: element<HTMLButtonElement>("reader-previous"),
    next: element<HTMLButtonElement>("reader-next"),
    returnToReference: element<HTMLButtonElement>("reader-return"),
    status: element("reader-status"),
    progress: {
      toolbar: readerToolbar,
      header: siteHeader,
      contents,
      error: element("reader-progress-error"),
    },
    bookmarks: {
      panel: bookmarkPanel,
      resume: element<HTMLButtonElement>("reader-continue"),
      here: element<HTMLButtonElement>("reader-bookmark-here"),
      hereLabel: element("reader-bookmark-here-label"),
      target: element("reader-bookmark-target"),
      status: element("reader-bookmark-status"),
      list: element<HTMLUListElement>("reader-bookmark-list"),
      filters: element("reader-bookmark-filters"),
      scroll: element("reader-bookmark-scroll"),
    },
    annotation: {
      tools: element("reader-annotation-actions"),
      highlight: element<HTMLButtonElement>("reader-selection-highlight"),
      review: element<HTMLButtonElement>("reader-selection-review"),
      note: element<HTMLButtonElement>("reader-selection-note"),
      related: element<HTMLButtonElement>("reader-selection-related"),
      show: element<HTMLButtonElement>("reader-selection-bookmark"),
      choices: element("reader-selection-choices"),
      status: element("reader-annotation-status"),
      markers: element("reader-bookmark-markers"),
    },
    consultationAnnotations: {
      contents: element("reader-comparison-content"),
      markers: element("reader-consultation-bookmark-markers"),
    },
    noteEditor: {
      section: element("reader-note-editor"),
      header: siteHeader,
      outline: outlinePanel,
      outlineDivider: splitter,
      panes: element("reader-note-panes"),
      passage: element("reader-note-passage"),
      divider: element("reader-note-divider"),
      input: element<HTMLTextAreaElement>("reader-note-input"),
      done: element<HTMLButtonElement>("reader-note-done"),
      closeButton: element<HTMLButtonElement>("reader-note-close"),
      discard: element<HTMLButtonElement>("reader-note-discard"),
      status: element("reader-note-status"),
      passageStatus: element("reader-note-passage-status"),
      excerpt: element("reader-note-excerpt"),
    },
    search: {
      panel: searchPanel,
      field: element<HTMLInputElement>("reader-search-query"),
      count: element("reader-search-count"),
      status: element("reader-search-status"),
      previous: element<HTMLButtonElement>("reader-search-previous"),
      next: element<HTMLButtonElement>("reader-search-next"),
      close: element<HTMLButtonElement>("reader-search-close"),
    },
    skim: element<HTMLButtonElement>("reader-skim"),
    history: {
      back: element<HTMLButtonElement>("reader-history-back"),
      forward: element<HTMLButtonElement>("reader-history-forward"),
    },
    onComparisonReaderChanged: () => {
      comparisonLifecycle.picker?.close(false);
      comparisonLifecycle.current?.beforeReaderChange();
    },
    onComparisonPrimaryPosition: () =>
      comparisonLifecycle.current?.primaryPositionChanged(),
    captureComparisonViewport: () =>
      comparisonLifecycle.current?.captureViewport(),
    onTabRoute: (key) => tabs?.routeChanged(key),
    onTabPosition: (key) => tabs?.readerPositionChanged(key),
    onTabSkimming: () => tabs?.beforeSkimming(),
    onRelated(quote, origin) {
      void tabs.openSearch().then(() => {
        if (!element("library-search").hidden)
          librarySearch.start(quote, { mode: "semantic", exclude: origin });
      });
    },
  },
  catalog.refresh,
  (consulted) => {
    if (consulted) announceLibraryChange();
    drive?.progressChanged();
  },
);
comparisonLifecycle.current = mountReadingComparison(
  {
    layout: readerLayout,
    header: siteHeader,
    primary: element("reader-column"),
    primaryContents: contents,
    primarySheet: element("reader-sheet"),
    panes: element("reader-comparison-panes"),
    divider: element("reader-comparison-divider"),
    secondary: element("reader-comparison-secondary"),
    secondaryContents: element("reader-comparison-content"),
    secondarySheet: element("reader-comparison-content").parentElement!,
    title: element("reader-comparison-title"),
    status: element("reader-comparison-status"),
    switchView: element<HTMLButtonElement>("reader-comparison-switch"),
    resume: element<HTMLButtonElement>("reader-comparison-resume"),
    layoutMenu: element<HTMLDetailsElement>("reader-comparison-layout"),
    viewControls: element("reader-comparison-controls"),
    primaryTab: element<HTMLButtonElement>("reader-comparison-primary-tab"),
    secondaryTab: element<HTMLButtonElement>("reader-comparison-secondary-tab"),
    mainTools: [
      bookmarkPanel,
      searchPanel,
      element<HTMLButtonElement>("reader-skim"),
    ],
  },
  reader,
  {
    startCrossBook: reader.startCrossBookComparison,
    async finishCrossBook(destination, readerChanging) {
      const origin = reader.captureTab()?.position.editionKey;
      await reader.finishCrossBookComparison(readerChanging);
      if (!destination) return;
      const opened = await tabs.openAt(destination, origin);
      if (!opened && reader.captureTab()?.position.editionKey === origin)
        setStatusMessage(
          element("reader-status"),
          "Impossible d’ouvrir ce passage dans son onglet.",
          true,
        );
    },
  },
);
const tabs = mountReadingTabs(
  {
    list: tabList,
    contents: readerPanel,
    primaryContents: contents,
  },
  {
    reader,
    read: readReadingTabs,
    change: changeReadingTabs,
    catalog: listBooks,
    changed: () => {
      announceLibraryChange();
      drive?.progressChanged();
    },
    report: (message) =>
      notifications.set("reading-tabs", {
        title: "Onglets de lecture",
        message,
      }),
    searchView(visible) {
      element("library-search").hidden = !visible;
      if (readerPanel.hidden) element("library").hidden = visible;
    },
    searchClosed: () => librarySearch.reset(),
  },
  reloadedBook,
);

const librarySearch = mountLibrarySearchPanel({
  catalog: listBooks,
  embedder: localSemanticEmbedder,
  open: (hit, query): Promise<boolean> =>
    tabs.openSearchMatch(
      {
        editionKey: hit.editionKey,
        fragmentId: hit.fragmentId,
        offsetRatio: 0,
        offsetPx: 0,
        blockHeight: 0,
      },
      {
        query: hit.matchText ?? query,
        occurrence: hit.occurrence,
        ...(hit.focus ? { focus: hit.focus } : {}),
      },
    ),
});
element("library-search-open").addEventListener("click", () => {
  void tabs.openSearch().then(() => {
    if (!element("library-search").hidden) librarySearch.focus();
  });
});

let lastIndexedCatalog: string | undefined;
async function cleanSemanticIndex() {
  try {
    const entries = await listBooks();
    const fingerprint = JSON.stringify(entries.map(({ key }) => key).sort());
    if (fingerprint === lastIndexedCatalog) return;
    lastIndexedCatalog = fingerprint;
    librarySearch.catalogChanged(entries);
    await pruneSemanticIndex(entries);
    notifications.set("semantic-index", undefined);
  } catch {
    lastIndexedCatalog = undefined;
    notifications.set("semantic-index", {
      title: "Index de recherche",
      message:
        "La mise à jour de l’index local a échoué. Elle sera retentée lors de la prochaine actualisation de la bibliothèque.",
    });
  }
}

comparisonLifecycle.picker = mountComparisonBookPicker(
  {
    trigger: element<HTMLButtonElement>("reader-compare-book-trigger"),
    menu: element<HTMLDetailsElement>("reader-comparison-layout"),
    dialog: element<HTMLDialogElement>("reader-compare-book-dialog"),
    openTabs: element("reader-compare-book-tabs"),
    library: element("reader-compare-book-library"),
    showLibrary: element<HTMLButtonElement>("reader-compare-book-show-library"),
    status: element("reader-compare-book-status"),
    close: element<HTMLButtonElement>("reader-compare-book-close"),
  },
  {
    async listCandidates() {
      const candidates = await tabs.comparisonBooks();
      return Promise.all(
        candidates.map(async ({ entry, isOpen, position }) => {
          const fragmentId = position?.fragmentId;
          const manifest = fragmentId
            ? await readManifest(entry.key).catch(() => undefined)
            : undefined;
          const section =
            fragmentId &&
            manifest?.sections.find(({ fragmentIds }) =>
              fragmentIds.includes(fragmentId),
            )?.title;
          return {
            editionKey: entry.key,
            title: entry.title,
            isOpen,
            ...(section ? { section } : {}),
          };
        }),
      );
    },
    async choose({ editionKey }, signal) {
      const match = (await tabs.comparisonBooks()).find(
        ({ entry }) => entry.key === editionKey,
      );
      signal.throwIfAborted();
      if (!match) throw new Error("Ouvrage indisponible sur cet appareil.");
      const { position, anchor } = match.position
        ? { position: match.position, anchor: undefined }
        : await comparisonPosition(match.entry, signal);
      signal.throwIfAborted();
      const layout =
        outlinePanel.parentElement === readerLayout ? "side" : "stack";
      const opened = await comparisonLifecycle.current?.openCrossBook(
        position,
        layout,
        signal,
        anchor,
      );
      if (!opened)
        throw new Error("Impossible d’ouvrir cet ouvrage pour le comparer.");
    },
  },
);

async function comparisonPosition(entry: CatalogEntry, signal: AbortSignal) {
  const last = await reader.comparisonResumePosition(entry.key, signal);
  const fragmentId = last?.fragmentId ?? entry.firstFragmentId;
  if (!fragmentId)
    throw new Error("Cet ouvrage ne contient aucun passage disponible.");
  return {
    position: {
      editionKey: entry.key,
      fragmentId,
      ...(last?.blockId ? { blockId: last.blockId } : {}),
      offsetPx: 0,
      offsetRatio: 0,
      blockHeight: 0,
    },
    anchor: last?.anchor,
  };
}

function announceLibraryChange() {
  libraryUpdates?.postMessage("changed");
}

function refreshLibraryViews() {
  catalog.refresh();
  void refreshReadingView();
}

async function refreshReadingView() {
  if (await reader.refreshAfterSync()) {
    setStatusMessage(
      element("book-backup-status"),
      "La bibliothèque a changé depuis l’ouverture de cet ouvrage.",
    );
    return;
  }
  const comparison = comparisonLifecycle.current;
  const edition = comparison?.comparedEdition();
  if (!edition) return;
  const available = await readManifest(edition).then(Boolean, () => true);
  if (available || comparison?.comparedEdition() !== edition) return;
  await comparison.closeCrossBook();
  setStatusMessage(
    element("reader-status"),
    "L’ouvrage comparé a été retiré de la bibliothèque.",
  );
}

libraryUpdates?.addEventListener("message", ({ data }) => {
  if (data === "changed") refreshLibraryViews();
});

if (import.meta.env.PROD) {
  const driveClient = isDemo
    ? undefined
    : (import.meta.env.VITE_DRIVE_CLIENT_ID as string | undefined);
  if (driveClient) {
    const clientId = driveClient;
    const panel = element<HTMLDetailsElement>("drive-panel");
    const progressResume = element<HTMLButtonElement>("drive-progress-resume");
    const activityIndicator = element("drive-sync-indicator");
    const activityStatus = element("drive-sync-activity");
    panel.hidden = false;
    activityIndicator.hidden = false;
    function openDriveSettings() {
      panel.open = true;
      showSettings();
      panel.querySelector("summary")?.focus();
      void loadDrive();
    }
    function updateProgressAction(notice?: DrivePanelNotice) {
      const resume = notice?.progressPending ? notice.resume : undefined;
      const shouldRestoreFocus =
        !resume && document.activeElement === progressResume;
      progressResume.hidden = !resume;
      progressResume.disabled = notice?.busy === true;
      progressResume.onclick = resume ?? null;
      if (!shouldRestoreFocus) return;
      if (notificationPanel.hidden) focusCurrentView();
      else notificationToggle.focus({ preventScroll: true });
    }
    function driveNoticeAction(notice: DrivePanelNotice) {
      if (notice.resume) {
        return {
          id: "drive-attention",
          label: driveResumeLabel(notice),
          run: notice.resume,
          disabled: notice.busy === true,
        };
      }
      if (!notice.waiting)
        return {
          id: "drive-notification-settings",
          label: "Ouvrir les paramètres Drive",
          run: openDriveSettings,
        };
      return undefined;
    }
    function publishDriveNotice(notice?: DrivePanelNotice) {
      if (!notice) {
        notifications.set("drive");
        updateProgressAction();
        return;
      }
      const action = driveNoticeAction(notice);
      notifications.set("drive", {
        title: "Google Drive",
        message: notice.message,
        ...(action ? { action } : {}),
      });
      updateProgressAction(notice);
    }
    function loadDrive() {
      driveLoading ??= import("./sync/drive-controller")
        .then(({ startDriveController }) => {
          drive = startDriveController(
            panel,
            clientId,
            () => {
              refreshLibraryViews();
              announceLibraryChange();
            },
            publishDriveNotice,
            (activity) => {
              const label = activity ? driveSyncActivityLabels[activity] : "";
              if (activity) activityIndicator.dataset.activity = activity;
              else delete activityIndicator.dataset.activity;
              activityIndicator.title = label;
              if (activityStatus.textContent !== label)
                activityStatus.textContent = label;
            },
          );
          return drive;
        })
        .catch(() => {
          driveLoading = undefined;
          const message =
            "Impossible de charger la synchronisation Google Drive.";
          element("drive-status").textContent = message;
          publishDriveNotice({ message });
          return undefined;
        });
    }
    loadDrive();
    panel.addEventListener("toggle", () => {
      if (panel.open) void loadDrive();
    });
  }
  startInstallSupport({
    installButton: element<HTMLButtonElement>("install-app"),
    installStatus: element("install-status"),
  });
  let preparation: Promise<() => void> | undefined;
  async function prepareReaderAndTabs() {
    const releaseTabs = await tabs.prepareUpdate();
    try {
      const releaseReader = await reader.prepareUpdate();
      return () => {
        releaseReader();
        releaseTabs();
      };
    } catch (error) {
      releaseTabs();
      throw error;
    }
  }
  function prepareUpdate() {
    preparation ??= Promise.allSettled([
      catalog.prepareUpdate(),
      prepareReaderAndTabs(),
      driveLoading?.then((controller) => controller?.settleForUpdate()),
      backup.settleForUpdate(),
    ]).then(([catalogResult, readerResult, driveResult, backupResult]) => {
      function release() {
        preparation = undefined;
        catalog.resumeAfterUpdate();
        if (readerResult.status === "fulfilled") readerResult.value();
        if (driveResult.status === "fulfilled") driveResult.value?.();
        if (backupResult.status === "fulfilled") backupResult.value();
      }
      const outcome = [
        catalogResult,
        readerResult,
        driveResult,
        backupResult,
      ].find((result) => result.status === "rejected");
      if (outcome) {
        release();
        throw outcome.reason;
      }
      return release;
    });
    return preparation;
  }
  void registerOfflineWorker(
    element("offline-status"),
    element<HTMLButtonElement>("update"),
    prepareUpdate,
    undefined,
    () => {
      reader.preservePositionForReload();
      window.location.reload();
    },
  );
}

function driveResumeLabel(notice: DrivePanelNotice) {
  if (notice.busy) return "Autorisation en cours…";
  return notice.progressPending
    ? resumeProgressLabel
    : "Reprendre Google Drive";
}
