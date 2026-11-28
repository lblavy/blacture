import "./styles.css";
import { mountBackupPanel } from "./backup/backup-panel";
import { startImportScreen } from "./import-screen";
import { startInstallSupport } from "./install-support";
import { mountNotifications } from "./notifications";
import { startReader } from "./reader";
import { mountReaderChrome } from "./reader/chrome";
import { mountReaderSplit } from "./reader/split-pane";
import { startStoragePersistence } from "./storage-persistence";
import type { startDriveController } from "./sync/drive-controller";
import { resumeProgressLabel, type DrivePanelNotice } from "./sync/drive-panel";
import { registerOfflineWorker } from "./worker-client";

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Élément absent : ${id}`);
  return node as T;
}

const settingsDialog = element<HTMLDialogElement>("settings-dialog");
element("library-settings").addEventListener("click", () => {
  settingsDialog.showModal();
});

const notificationPanel = element<HTMLDetailsElement>("notifications");
const notificationToggle = element("notifications-toggle");
function focusCurrentView() {
  element(element("reader").hidden ? "library-settings" : "reader-back").focus({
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
  [element("backup-status"), "Sauvegarde locale"],
  [element("book-backup-status"), "Copie locale de l’ouvrage"],
]);

const persistence = import.meta.env.PROD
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
const backup = mountBackupPanel(
  element<HTMLDetailsElement>("backup-panel"),
  {
    status: element("book-backup-status"),
    cancel: element<HTMLButtonElement>("book-backup-cancel"),
  },
  () => catalog.refresh(),
  () => catalog.refreshControls(),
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
  },
  {
    open: (entry) => reader.open(entry),
    resume: (entry, kind) => reader.resume(entry, kind),
    setBookMode: (entry, mode) => reader.setBookMode(entry, mode),
    backup,
    changed: (hasBooks) => {
      void drive?.refreshLocal();
      persistence?.libraryChanged(hasBooks);
    },
  },
);

const contents = element("fragment-preview");
const readerPanel = element("reader");
const readerToolbar = element("reader-toolbar");
const readerLayout = element("reader-layout");
const splitter = element("reader-split");
const outlinePanel = element<HTMLDetailsElement>("reader-toc-panel");
mountReaderChrome({
  toolbar: readerToolbar,
  layout: readerLayout,
  outline: outlinePanel,
  settings: element<HTMLDetailsElement>("reader-settings"),
  splitter,
  notifications: notificationPanel,
});
mountReaderSplit({
  reader: readerPanel,
  toolbar: readerToolbar,
  layout: readerLayout,
  handle: splitter,
  siteHeader: element("site-header"),
});
const reader = startReader(
  {
    library: element("library"),
    panel: readerPanel,
    heading: element("reader-title"),
    contents,
    outline: element("reader-toc"),
    outlinePanel,
    fontSize: element<HTMLInputElement>("reader-font-size"),
    previous: element<HTMLButtonElement>("reader-previous"),
    next: element<HTMLButtonElement>("reader-next"),
    returnToLibrary: element<HTMLButtonElement>("reader-back"),
    returnToReference: element<HTMLButtonElement>("reader-return"),
    status: element("reader-status"),
    progress: {
      toolbar: readerToolbar,
      contents,
      error: element("reader-progress-error"),
    },
  },
  catalog.refresh,
  () => drive?.progressChanged(),
);

if (import.meta.env.PROD) {
  const driveClient = import.meta.env.VITE_DRIVE_CLIENT_ID as
    string | undefined;
  if (driveClient) {
    const clientId = driveClient;
    const panel = element<HTMLDetailsElement>("drive-panel");
    const progressResume = element<HTMLButtonElement>("drive-progress-resume");
    panel.hidden = false;
    function openDriveSettings() {
      panel.open = true;
      if (!settingsDialog.open) settingsDialog.showModal();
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
            catalog.refresh,
            publishDriveNotice,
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
  function prepareUpdate() {
    preparation ??= Promise.allSettled([
      catalog.prepareUpdate(),
      reader.prepareUpdate(),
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
