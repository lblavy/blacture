import { afterEach, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import * as comparison from "../src/reader/comparison";
import * as bookPicker from "../src/reader/comparison-book-picker";
import {
  listBooks,
  readManifest,
  readReadingTabs,
  type Manifest,
} from "../src/storage";
import type { DrivePanelNotice } from "../src/sync/drive-panel";

const {
  start,
  startReader,
  openBook,
  refreshAfterSync,
  refreshCatalog,
  startDrive,
  register,
  install,
  startPersistence,
} = vi.hoisted(() => ({
  start: vi.fn(),
  startReader: vi.fn(),
  openBook: vi.fn(),
  refreshAfterSync: vi.fn().mockResolvedValue(false),
  refreshCatalog: vi.fn(),
  startDrive: vi.fn(),
  register: vi.fn(),
  install: vi.fn(),
  startPersistence: vi.fn<
    typeof import("../src/storage-persistence").startStoragePersistence
  >(() => ({ libraryChanged: vi.fn(), dispose: vi.fn() })),
}));
vi.mock("../src/import-screen", () => ({ startImportScreen: start }));
vi.mock("../src/reader", () => ({ startReader }));
vi.mock("../src/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/storage")>()),
  listBooks: vi.fn().mockResolvedValue([]),
  readReadingTabs: vi.fn().mockResolvedValue([]),
}));
vi.mock("../src/worker-client", () => ({ registerOfflineWorker: register }));
vi.mock("../src/install-support", () => ({ startInstallSupport: install }));
vi.mock("../src/storage-persistence", () => ({
  startStoragePersistence: startPersistence,
}));
vi.mock("../src/sync/drive-controller", () => ({
  startDriveController: startDrive,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

it("prepares the local book chooser and restores an anchored position when comparing", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  const capture = vi
    .spyOn(bookPicker, "mountComparisonBookPicker")
    .mockReturnValue({ close: vi.fn() });
  const mountComparison = comparison.mountReadingComparison;
  const openCrossBook = vi.fn().mockResolvedValue(true);
  const closeCrossBook = vi.fn().mockResolvedValue(undefined);
  const comparedEdition = vi.fn();
  const mount = vi
    .spyOn(comparison, "mountReadingComparison")
    .mockImplementation((...args) => ({
      ...mountComparison(...args),
      openCrossBook,
      comparedEdition,
      closeCrossBook,
    }));
  const manifest = vi.spyOn(await import("../src/storage"), "readManifest");
  const first = {
    key: '["A","one"]',
    title: "A",
    resourceBytes: 0,
    firstFragmentId: "intro-a",
  };
  const second = {
    key: '["B","one"]',
    title: "B",
    resourceBytes: 0,
    firstFragmentId: "intro-b",
  };
  const position = {
    editionKey: first.key,
    fragmentId: "chapter",
    blockHeight: 20,
    offsetPx: 4,
    offsetRatio: 0.2,
  };
  vi.mocked(listBooks).mockResolvedValue([first, second]);
  vi.mocked(readReadingTabs).mockResolvedValue([
    { workId: "A", opening: "one", position },
  ]);
  const comparisonResumePosition = vi.fn().mockResolvedValue({
    fragmentId: "previous",
    anchor: "quoted",
    blockId: "paragraph",
  });
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ refreshAfterSync, comparisonResumePosition });
  manifest.mockResolvedValue({
    sections: [{ title: "Chapitre A", fragmentIds: ["chapter"] }],
  } as Manifest);
  try {
    await import("../src/main");
    const actions = capture.mock.calls[0]![1];
    const candidates = await actions.listCandidates();
    expect(candidates).toEqual([
      {
        editionKey: first.key,
        title: "A",
        isOpen: true,
        section: "Chapitre A",
      },
      { editionKey: second.key, title: "B", isOpen: false },
    ]);
    const signal = new AbortController().signal;
    await actions.choose(candidates[0]!, signal);
    expect(openCrossBook).toHaveBeenLastCalledWith(
      position,
      "stack",
      signal,
      undefined,
    );
    await actions.choose(candidates[1]!, signal);
    expect(openCrossBook).toHaveBeenLastCalledWith(
      {
        editionKey: second.key,
        fragmentId: "previous",
        blockId: "paragraph",
        blockHeight: 0,
        offsetPx: 0,
        offsetRatio: 0,
      },
      "stack",
      signal,
      "quoted",
    );
    comparisonResumePosition.mockResolvedValueOnce(undefined);
    await actions.choose(candidates[1]!, signal);
    expect(openCrossBook).toHaveBeenLastCalledWith(
      expect.objectContaining({
        editionKey: second.key,
        fragmentId: "intro-b",
      }),
      "stack",
      signal,
      undefined,
    );
    openCrossBook.mockResolvedValueOnce(false);
    await expect(actions.choose(candidates[0]!, signal)).rejects.toThrow(
      "Impossible d’ouvrir",
    );
    await expect(
      actions.choose({ ...candidates[1]!, editionKey: "removed" }, signal),
    ).rejects.toThrow("indisponible");

    comparedEdition.mockReturnValue(second.key);
    manifest.mockResolvedValueOnce(undefined);
    start.mock.calls[0]![1].organized();
    await vi.waitFor(() => expect(closeCrossBook).toHaveBeenCalledOnce());
    expect(readManifest).toHaveBeenLastCalledWith(second.key);
    expect(document.querySelector("#reader-status")?.textContent).toContain(
      "retiré de la bibliothèque",
    );
  } finally {
    capture.mockRestore();
    mount.mockRestore();
    manifest.mockRestore();
    vi.mocked(listBooks).mockResolvedValue([]);
    vi.mocked(readReadingTabs).mockResolvedValue([]);
  }
});

it("mounts the import screen and registers offline support in production", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  await import("../src/main");
  expect(startReader).toHaveBeenCalledWith(
    expect.objectContaining({
      panel: document.querySelector("#reader"),
      contents: document.querySelector("#fragment-preview"),
      outline: document.querySelector("#reader-toc"),
    }),
    refreshCatalog,
    expect.any(Function),
  );
  expect(start).toHaveBeenCalledWith(
    expect.objectContaining({ file: document.querySelector("#markdown-file") }),
    expect.objectContaining({
      open: expect.any(Function),
    }),
  );
  expect(register).toHaveBeenCalledWith(
    document.querySelector("#offline-status"),
    document.querySelector("#update"),
    expect.any(Function),
    undefined,
    expect.any(Function),
  );
  expect(install).toHaveBeenCalledWith(
    expect.objectContaining({
      installButton: document.querySelector("#install-app"),
    }),
  );
  expect(startPersistence).toHaveBeenCalledWith(
    document.querySelector("#persistence-status"),
    expect.any(Function),
  );
});

it("forwards catalogue availability and exposes persistence retry in notifications", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  const libraryChanged = vi.fn();
  startPersistence.mockReturnValueOnce({ libraryChanged, dispose: vi.fn() });
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  await import("../src/main");
  const catalogueChanged = start.mock.calls[0]?.[1]?.changed as (
    hasBooks: boolean,
  ) => void;
  catalogueChanged(false);
  catalogueChanged(true);
  expect(libraryChanged.mock.calls).toEqual([[false], [true]]);

  const report = startPersistence.mock.calls[0]![1];
  const retry = vi.fn();
  report({
    message: "Le navigateur n’a pas accordé le stockage persistant.",
    retry,
  });
  const notifications =
    document.querySelector<HTMLDetailsElement>("#notifications")!;
  expect(notifications.hidden).toBe(false);
  notifications.open = true;
  const button =
    document.querySelector<HTMLButtonElement>("#retry-persistence")!;
  expect(button.textContent).toBe("Réessayer");
  button.click();
  expect(retry).toHaveBeenCalledOnce();
  report();
  expect(notifications.hidden).toBe(true);
});

it("forwards changes to the reading journal to the Drive controller", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_DRIVE_CLIENT_ID", "browser-test-client");
  const progressChanged = vi.fn();
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  startDrive.mockReturnValue({ progressChanged });
  await import("../src/main");
  await vi.waitFor(() => expect(startDrive).toHaveBeenCalledOnce());
  const onJournalChange = startReader.mock.calls[0]?.[2] as () => void;
  onJournalChange();
  expect(progressChanged).toHaveBeenCalledOnce();
});

it("updates the other open view after a library change without echoing the signal", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  const channel = new EventTarget();
  const sent = vi.fn();
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      postMessage = sent;
      addEventListener = channel.addEventListener.bind(channel);
    },
  );
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  refreshAfterSync.mockResolvedValueOnce(true);
  await import("../src/main");
  channel.dispatchEvent(new MessageEvent("message", { data: "changed" }));
  expect(refreshCatalog).toHaveBeenCalledOnce();
  expect(refreshAfterSync).toHaveBeenCalledOnce();
  await vi.waitFor(() =>
    expect(
      document.querySelector("#book-backup-status")?.textContent,
    ).toContain("La bibliothèque a changé"),
  );
  expect(sent).not.toHaveBeenCalled();
  const onJournalChange = startReader.mock.calls[0]?.[2] as (
    consulted?: boolean,
  ) => void;
  onJournalChange();
  expect(sent).not.toHaveBeenCalled();
  onJournalChange(true);
  expect(sent).toHaveBeenCalledExactlyOnceWith("changed");
});

it("surfaces only explicit errors in the common banner", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  await import("../src/main");
  const notifications =
    document.querySelector<HTMLDetailsElement>("#notifications")!;
  const importStatus = document.querySelector("#import-status")!;
  const readerStatus = document.querySelector("#reader-status")!;
  const list = document.querySelector("#notification-list")!;
  const toggle = document.querySelector("#notifications-toggle")!;
  expect(notifications.hidden).toBe(true);

  importStatus.textContent = "Import terminé.";
  readerStatus.textContent = "Chargement du passage…";
  await Promise.resolve();
  expect(notifications.hidden).toBe(true);

  importStatus.textContent = "Impossible de lire ce fichier.";
  importStatus.setAttribute("data-error", "");
  readerStatus.textContent =
    "Impossible de charger le passage. <img src=example>";
  readerStatus.setAttribute("data-error", "");
  await vi.waitFor(() => expect(notifications.hidden).toBe(false));
  expect(notifications.open).toBe(false);
  expect(toggle.getAttribute("aria-label")).toBe("Notifications (2)");
  expect(list.children).toHaveLength(2);
  expect(list.textContent).toContain("Impossible de lire ce fichier.");
  expect(list.textContent).toContain(
    "Impossible de charger le passage. <img src=example>",
  );
  expect(list.querySelector("img")).toBeNull();
  notifications.open = true;
  toggle.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  expect(notifications.open).toBe(false);
  notifications.open = true;
  document
    .querySelector(".library-heading")
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(notifications.open).toBe(false);

  importStatus.replaceChildren();
  readerStatus.removeAttribute("data-error");
  await vi.waitFor(() => expect(notifications.hidden).toBe(true));
  expect(list.children).toHaveLength(0);
});

it("offers settings for Drive activation and preserves the direct renewal action", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_DRIVE_CLIENT_ID", "browser-test-client");
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  const refreshOrganization = vi.fn();
  startDrive.mockReturnValueOnce({ refreshOrganization });
  await import("../src/main");
  await vi.waitFor(() => expect(startDrive).toHaveBeenCalledOnce());
  const publish = startDrive.mock.calls[0]?.[3] as (
    notice?: DrivePanelNotice,
  ) => void;
  const notifications =
    document.querySelector<HTMLDetailsElement>("#notifications")!;
  const settings =
    document.querySelector<HTMLDialogElement>("#settings-dialog")!;
  const drivePanel =
    document.querySelector<HTMLDetailsElement>("#drive-panel")!;
  const resume = vi.fn();
  const showModal = vi.fn(() => {
    settings.open = true;
  });
  Object.defineProperty(settings, "showModal", { value: showModal });

  publish({ message: "Activez la synchronisation de toute la bibliothèque." });
  expect(notifications.hidden).toBe(false);
  expect(document.querySelector("#drive-attention")).toBeNull();
  notifications.open = true;
  document
    .querySelector<HTMLButtonElement>("#drive-notification-settings")
    ?.click();
  expect(settings.open).toBe(true);
  expect(notifications.open).toBe(false);
  expect(showModal).toHaveBeenCalledOnce();
  expect(drivePanel.open).toBe(true);
  expect(refreshOrganization).toHaveBeenCalledOnce();
  settings.open = false;

  publish({ message: "Jeton expiré.", resume });
  notifications.open = true;
  document.querySelector<HTMLButtonElement>("#drive-attention")?.click();
  expect(resume).toHaveBeenCalledOnce();
  expect(notifications.open).toBe(false);
  publish();
  expect(notifications.hidden).toBe(true);
  expect(notifications.open).toBe(false);
  expect(document.activeElement?.id).toBe("library-settings");
});

it("offers pending progress synchronization directly in the banner using the real click", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_DRIVE_CLIENT_ID", "browser-test-client");
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  await import("../src/main");
  await vi.waitFor(() => expect(startDrive).toHaveBeenCalledOnce());
  const publish = startDrive.mock.calls[0]?.[3] as (
    notice?: DrivePanelNotice & { progressPending?: boolean },
  ) => void;
  const button = document.querySelector<HTMLButtonElement>(
    "#drive-progress-resume",
  );
  const expand = document.querySelector<HTMLDetailsElement>("#notifications")!;
  const resume = vi.fn();
  publish({ message: "Jeton expiré.", resume });
  expect(button?.hidden).toBe(true);

  const message =
    "Modifications enregistrées sur cet appareil. Synchronisation en attente.";
  publish({ message, progressPending: true, resume });
  expect(button?.hidden).toBe(false);
  expect(expand.open).toBe(false);
  expect(expand.textContent).toContain(message);
  button?.click();
  expect(resume).toHaveBeenCalledOnce();

  publish({ message, progressPending: true, resume, busy: true });
  expect(button?.disabled).toBe(true);
  button?.click();
  expect(resume).toHaveBeenCalledOnce();
  publish({ message, progressPending: true, waiting: true });
  expect(button?.hidden).toBe(true);
  expect(expand.hidden).toBe(false);
  expect(expand.querySelector("button")).toBeNull();
  publish();
  expect(expand.hidden).toBe(true);
});

it("shares update preparation and restores the app when activation is cancelled", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  const restoreReader = vi.fn();
  const restoreCatalog = vi.fn();
  const prepareReader = vi.fn().mockResolvedValue(restoreReader);
  const prepareCatalog = vi.fn().mockResolvedValue(undefined);
  const refreshControls = vi.fn();
  start.mockReturnValue({
    refresh: refreshCatalog,
    refreshControls,
    prepareUpdate: prepareCatalog,
    resumeAfterUpdate: restoreCatalog,
  });
  startReader.mockReturnValue({ prepareUpdate: prepareReader });
  await import("../src/main");
  const prepare = register.mock.calls[0]?.[2] as () => Promise<() => void>;
  const first = prepare();
  expect(prepare()).toBe(first);
  const release = await first;
  expect(prepareReader).toHaveBeenCalledOnce();
  expect(prepareCatalog).toHaveBeenCalledOnce();
  expect(refreshControls).toHaveBeenCalledOnce();
  release();
  expect(restoreReader).toHaveBeenCalledOnce();
  expect(restoreCatalog).toHaveBeenCalledOnce();
  expect(refreshControls).toHaveBeenCalledTimes(2);
  expect(prepare()).not.toBe(first);
});

it("releases a prepared reader and allows a new attempt after an import error", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  const restoreReader = vi.fn();
  const restoreCatalog = vi.fn();
  start.mockReturnValue({
    refresh: refreshCatalog,
    refreshControls: vi.fn(),
    prepareUpdate: vi
      .fn()
      .mockRejectedValueOnce(new Error("Import interrompu"))
      .mockResolvedValue(undefined),
    resumeAfterUpdate: restoreCatalog,
  });
  startReader.mockReturnValue({
    prepareUpdate: vi.fn().mockResolvedValue(restoreReader),
  });
  await import("../src/main");
  const prepare = register.mock.calls[0]?.[2] as () => Promise<() => void>;
  await expect(prepare()).rejects.toThrow("Import interrompu");
  expect(restoreReader).toHaveBeenCalledOnce();
  expect(restoreCatalog).toHaveBeenCalledOnce();
  expect(await prepare()).toEqual(expect.any(Function));
});

it("mounts without installing a service worker in development", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  await import("../src/main");
  expect(start).toHaveBeenCalledOnce();
  expect(register).not.toHaveBeenCalled();
});

it("fails explicitly when the built page is missing required controls", async () => {
  document.body.replaceChildren();
  await expect(import("../src/main")).rejects.toThrow("Élément absent");
});

it("avoids Drive, persistence, personal files and backups in a demo build with a configured client", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_DRIVE_CLIENT_ID", "synthetic");
  vi.stubEnv("MODE", "demo");
  start.mockReturnValue({ refresh: refreshCatalog });
  startReader.mockReturnValue({ open: openBook, refreshAfterSync });
  await import("../src/main");
  expect(start.mock.calls[0]?.[1].allowImport).toBe(false);
  expect(start.mock.calls[0]?.[1].backup).toBeUndefined();
  expect(startDrive).not.toHaveBeenCalled();
  expect(startPersistence).not.toHaveBeenCalled();
  expect(document.querySelector<HTMLElement>("#drive-panel")?.hidden).toBe(
    true,
  );
});
