import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import page from "../index.html?raw";
import {
  bindDriveAccount,
  readDriveBinding,
  readDriveEnablement,
  readDriveTicket,
  writeDriveTicket,
  setDriveAutomaticReconnect,
  setDriveEnabled,
} from "../src/storage";
import { startDriveController } from "../src/sync/drive-controller";
import { DriveEditionRenderConflict } from "../src/sync/drive-library";
import type {
  DrivePanelNotice,
  DriveSyncActivity,
} from "../src/sync/drive-panel";
import type { DriveAuthorization } from "../src/sync/drive-transport";

const {
  connect,
  synchronizeAll,
  hasPendingDriveProgress,
  organizeFiles,
  hasRootFiles,
} = vi.hoisted(() => ({
  connect:
    vi.fn<(auth: DriveAuthorization) => Promise<{ accountId: string }>>(),
  synchronizeAll: vi.fn(),
  organizeFiles: vi.fn<(auth: DriveAuthorization) => Promise<number>>(),
  hasRootFiles: vi.fn<(auth: DriveAuthorization) => Promise<boolean>>(),
  hasPendingDriveProgress: vi.fn<(accountId: string) => Promise<boolean>>(),
}));
vi.mock("../src/sync/drive-library", async (original) => ({
  ...(await original<typeof import("../src/sync/drive-library")>()),
  createDriveLibrary: () => ({ connect, synchronizeAll }),
}));
vi.mock("../src/sync/drive-transport", async (original) => ({
  ...(await original<typeof import("../src/sync/drive-transport")>()),
  createDriveTransport: () => ({ organizeFiles, hasRootFiles }),
}));
vi.mock("../src/storage", async (original) => ({
  ...(await original<typeof import("../src/storage")>()),
  hasPendingDriveProgress,
}));

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetAllMocks();
  hasPendingDriveProgress.mockResolvedValue(false);
  hasRootFiles.mockResolvedValue(false);
});

afterEach(() => {
  document.body.replaceChildren();
  Reflect.deleteProperty(navigator, "locks");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("offers an explicit and unchecked automatic reconnection preference", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  const checkbox = document.querySelector<HTMLInputElement>(
    "#drive-auto-reconnect",
  );
  expect(checkbox).not.toBeNull();
  expect(checkbox?.checked).toBe(false);
  const help = document.getElementById(
    checkbox!.getAttribute("aria-describedby")!,
  );
  expect(help?.textContent).toContain("Reprendre Google Drive");
});

it.each([false, true])(
  "retries interrupted disconnect cleanup at startup (re-enabled: %s)",
  async (reEnabled) => {
    document.body.innerHTML = new DOMParser().parseFromString(
      page,
      "text/html",
    ).body.innerHTML;
    const panel = document.querySelector<HTMLDetailsElement>("#drive-panel")!;
    const ticket = {
      id: "pending-id",
      location: "https://example.test/reprise",
      parent: "folder-id",
      finished: false,
    };
    await bindDriveAccount("test-account");
    await setDriveEnabled(false);
    await writeDriveTicket("test-account", "pending", ticket);
    let releaseLock!: () => void;
    const request = vi.fn(
      (
        _name: string,
        _options: unknown,
        callback: (lock: object) => Promise<void>,
      ) =>
        new Promise<void>((resolve, reject) => {
          releaseLock = () => {
            void callback({}).then(resolve, reject);
          };
        }),
    );
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request },
    });
    const controller = startDriveController(panel, "synthetic-client", vi.fn());
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    if (reEnabled) await setDriveEnabled(true);
    releaseLock();
    await request.mock.results[0]!.value;
    expect(await readDriveTicket("test-account", "pending")).toEqual(
      reEnabled ? ticket : { id: ticket.id, finished: false },
    );
    await controller.settleForUpdate();
  },
);

it("remembers explicit permission, tries only once on relaunch, and preserves manual recovery", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  const panel = document.querySelector<HTMLDetailsElement>("#drive-panel")!;
  const notify = vi.fn<(notice?: DrivePanelNotice) => void>();
  const checkbox = panel.querySelector<HTMLInputElement>(
    "#drive-auto-reconnect",
  )!;
  const button = panel.querySelector<HTMLButtonElement>("#drive-connect")!;
  const request = vi.fn();
  vi.stubGlobal("google", {
    accounts: {
      oauth2: {
        initTokenClient: (config: {
          error_callback(error: { type: string }): void;
        }) => ({
          requestAccessToken(options: { prompt: string }) {
            request(options.prompt);
            config.error_callback({ type: "popup_failed_to_open" });
          },
        }),
      },
    },
  });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const enabled = await setDriveEnabled(true);
  await bindDriveAccount("test-account");
  const first = startDriveController(
    panel,
    "synthetic-client",
    vi.fn(),
    notify,
  );
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(request).not.toHaveBeenCalled();
  checkbox.click();
  await vi.waitFor(async () =>
    expect((await readDriveEnablement()).automaticReconnect).toBe(true),
  );
  window.dispatchEvent(new Event("focus"));
  expect(request).not.toHaveBeenCalled();
  await first.settleForUpdate();
  const reopened = new DOMParser()
    .parseFromString(page, "text/html")
    .querySelector<HTMLDetailsElement>("#drive-panel")!;
  document.body.replaceChildren(reopened);
  const second = startDriveController(
    reopened,
    "synthetic-client",
    vi.fn(),
    notify,
  );
  await vi.waitFor(() =>
    expect(notify.mock.lastCall?.[0]?.message).toMatch(
      /reconnexion automatique/u,
    ),
  );
  expect(request.mock.calls).toEqual([["none"]]);
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("online"));
  expect(request).toHaveBeenCalledOnce();
  notify.mock.lastCall?.[0]?.resume?.();
  expect(request.mock.calls).toEqual([["none"], [""]]);
  await second.settleForUpdate();
  await setDriveEnabled(false);
  await expect(readDriveEnablement()).resolves.toEqual({
    enabled: false,
    generation: enabled.generation + 1,
  });
});

it.each(["opt-out", "wrong account"] as const)(
  "rejects an in-flight automatic grant after %s",
  async (reason) => {
    document.body.innerHTML = new DOMParser().parseFromString(
      page,
      "text/html",
    ).body.innerHTML;
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    await bindDriveAccount("test-account");
    const enabled = await setDriveEnabled(true);
    await setDriveAutomaticReconnect(true, enabled.generation);
    let finish!: (result: { accountId: string }) => void;
    connect.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const request = vi.fn();
    vi.stubGlobal("google", {
      accounts: {
        oauth2: {
          initTokenClient: (config: { callback(response: unknown): void }) => ({
            requestAccessToken(options: { prompt: string }) {
              request(options.prompt);
              config.callback({
                access_token: "synthetic-token",
                expires_in: 3_600,
                scope: "https://www.googleapis.com/auth/drive.file",
              });
            },
          }),
        },
      },
    });
    const notify = vi.fn<(notice?: DrivePanelNotice) => void>();
    const panel = document.querySelector<HTMLDetailsElement>("#drive-panel")!;
    const controller = startDriveController(
      panel,
      "synthetic-client",
      vi.fn(),
      notify,
    );
    await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce());
    expect(request).toHaveBeenCalledWith("none");
    if (reason === "opt-out")
      await setDriveAutomaticReconnect(false, enabled.generation);
    finish({
      accountId: reason === "opt-out" ? "test-account" : "another-account",
    });
    await vi.waitFor(() =>
      expect(notify.mock.lastCall?.[0]?.message).toMatch(
        reason === "opt-out"
          ? /reconnexion automatique/u
          : /associé à un autre compte/u,
      ),
    );
    expect(synchronizeAll).not.toHaveBeenCalled();
    expect(await readDriveBinding()).toBe("test-account");
    expect(await readDriveEnablement()).toEqual(
      reason === "opt-out" ? enabled : { ...enabled, automaticReconnect: true },
    );
    await controller.settleForUpdate();
  },
);

it("requires activation for an older profile and honours a disconnect during consent in another tab", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  await bindDriveAccount("test-account");
  const crossTab = new EventTarget();
  vi.stubGlobal("BroadcastChannel", function () {
    return crossTab;
  });
  let finishVerification!: (account: { accountId: string }) => void;
  const firstVerification = new Promise<{ accountId: string }>((resolve) => {
    finishVerification = resolve;
  });
  connect
    .mockReturnValueOnce(firstVerification)
    .mockResolvedValueOnce({ accountId: "test-account" });
  const requestAccessToken = vi.fn();
  const initTokenClient = vi.fn(
    (configuration: { callback: (credential: unknown) => void }) => ({
      requestAccessToken() {
        requestAccessToken();
        configuration.callback({
          access_token: "synthetic-token",
          expires_in: 3600,
          scope: "https://www.googleapis.com/auth/drive.file",
        });
      },
    }),
  );
  initTokenClient.mockImplementationOnce(() => {
    throw new Error("Fenêtre bloquée dans la simulation");
  });
  vi.stubGlobal("google", { accounts: { oauth2: { initTokenClient } } });
  const panel = document.querySelector<HTMLDetailsElement>("#drive-panel")!;
  const button = document.querySelector<HTMLButtonElement>("#drive-connect")!;
  const status = document.querySelector("#drive-status")!;
  const notify = vi.fn();
  const controller = startDriveController(
    panel,
    "synthetic-client",
    vi.fn(),
    notify,
  );

  const release = await controller.settleForUpdate();
  release();
  expect(button.disabled).toBe(true);
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith({
      message: expect.stringContaining("bibliothèque"),
    }),
  );
  expect(requestAccessToken).not.toHaveBeenCalled();
  expect(synchronizeAll).not.toHaveBeenCalled();

  panel.open = true;
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(initTokenClient).not.toHaveBeenCalled();
  button.click();
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith({
      message: expect.stringContaining("Impossible d’ouvrir la fenêtre Google"),
    }),
  );
  expect(connect).not.toHaveBeenCalled();
  button.click();
  await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce());

  const disabled = await setDriveEnabled(false);
  crossTab.dispatchEvent(new MessageEvent("message", { data: "disabled" }));
  expect(connect.mock.calls[0]?.[0].signal?.aborted).toBe(true);
  finishVerification({ accountId: "test-account" });
  await vi.waitFor(() =>
    expect(status.textContent).toBe("Google Drive déconnecté."),
  );
  expect(notify).toHaveBeenLastCalledWith();
  expect(await readDriveEnablement()).toEqual(disabled);

  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  button.click();
  await vi.waitFor(() =>
    expect(status.textContent).toBe("Connecté à Google Drive."),
  );
  expect(await readDriveEnablement()).toEqual({
    enabled: true,
    generation: disabled.generation,
  });
  expect(requestAccessToken).toHaveBeenCalledTimes(2);
  await controller.settleForUpdate();
});

it("keeps confirmed local progress visible while disconnected and clears the alert once authorized", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  await bindDriveAccount("test-account");
  await setDriveEnabled(true);
  vi.stubGlobal(
    "BroadcastChannel",
    class extends EventTarget {
      postMessage = vi.fn();
    },
  );
  let unsent = true;
  hasPendingDriveProgress.mockImplementation(async () => unsent);
  let online = false;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  let hidden = true;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: (
        _name: string,
        _options: unknown,
        callback: (lock: object) => Promise<void>,
      ) => callback({}),
    },
  });
  let confirmUpload!: () => void;
  synchronizeAll.mockImplementation(
    () =>
      new Promise((resolve) => {
        confirmUpload = () => {
          unsent = false;
          resolve({ changed: false, conflicts: 0 });
        };
      }),
  );
  connect.mockResolvedValue({ accountId: "test-account" });
  let dismiss = true;
  const requestAccessToken = vi.fn();
  vi.stubGlobal("google", {
    accounts: {
      oauth2: {
        initTokenClient: (configuration: {
          callback(credential: unknown): void;
          error_callback(error: { type: string }): void;
        }) => ({
          requestAccessToken() {
            requestAccessToken();
            if (dismiss) configuration.error_callback({ type: "popup_closed" });
            else
              configuration.callback({
                access_token: "synthetic-token",
                expires_in: 3600,
                scope: "https://www.googleapis.com/auth/drive.file",
              });
          },
        }),
      },
    },
  });
  const panel = document.querySelector<HTMLDetailsElement>("#drive-panel")!;
  const notify = vi.fn<(notice?: DrivePanelNotice) => void>();
  const currentNotice = () => notify.mock.lastCall?.[0];
  function resume() {
    const action = currentNotice()?.resume;
    expect(action).toBeTypeOf("function");
    action!();
  }
  const controller = startDriveController(
    panel,
    "synthetic-client",
    vi.fn(),
    notify,
  );
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        progressPending: true,
        message: expect.stringContaining(
          "Modifications enregistrées sur cet appareil",
        ),
      }),
    ),
  );
  expect(currentNotice()).not.toHaveProperty("resume");
  expect(hasPendingDriveProgress).toHaveBeenCalledWith("test-account");
  const checksBeforeReading = hasPendingDriveProgress.mock.calls.length;
  controller.progressChanged();
  controller.progressChanged();
  expect(hasPendingDriveProgress).toHaveBeenCalledTimes(checksBeforeReading);

  online = true;
  hidden = false;
  window.dispatchEvent(new Event("online"));
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(currentNotice()).toHaveProperty("resume"));
  expect(requestAccessToken).not.toHaveBeenCalled();
  resume();
  expect(requestAccessToken).toHaveBeenCalledTimes(1);
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        progressPending: true,
        busy: false,
        message: expect.stringContaining("interrompue"),
      }),
    ),
  );
  expect(synchronizeAll).not.toHaveBeenCalled();

  dismiss = false;
  resume();
  expect(requestAccessToken).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(synchronizeAll).toHaveBeenCalledOnce());
  expect(unsent).toBe(true);
  expect(currentNotice()).toBeUndefined();
  confirmUpload();
  await vi.waitFor(() =>
    expect(panel.querySelector("#drive-status")?.textContent).toBe(
      "Bibliothèque et progression synchronisées.",
    ),
  );
  expect(currentNotice()).toBeUndefined();

  synchronizeAll.mockResolvedValueOnce({
    changed: false,
    conflicts: 0,
    failure: new DriveEditionRenderConflict("Carnet du verger"),
  });
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() =>
    expect(currentNotice()?.message).toContain(
      "Conflit de rendu pour « Carnet du verger »",
    ),
  );
  expect(currentNotice()?.resume).toBeUndefined();
  expect(
    panel.querySelector<HTMLButtonElement>("#drive-disconnect")!.hidden,
  ).toBe(false);
  synchronizeAll.mockResolvedValueOnce({ changed: false, conflicts: 0 });
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(currentNotice()).toBeUndefined());

  hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  unsent = true;
  now += 3_600_001;
  expect(notify).toHaveBeenLastCalledWith();
  hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() =>
    expect(currentNotice()).toMatchObject({ progressPending: true }),
  );
  expect(currentNotice()).toHaveProperty("resume");
  await writeDriveTicket("test-account", "pending", {
    id: "pending-id",
    location: "https://example.test/reprise",
    parent: "folder-id",
    finished: false,
  });
  panel.querySelector<HTMLButtonElement>("#drive-disconnect")!.click();
  await vi.waitFor(async () =>
    expect(await readDriveTicket("test-account", "pending")).toEqual({
      id: "pending-id",
      finished: false,
    }),
  );
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith());
  online = true;
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(new Event("focus"));
  expect(notify).toHaveBeenLastCalledWith();
  await controller.settleForUpdate();
});

async function connectedSyncFixture() {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  await bindDriveAccount("test-account");
  await setDriveEnabled(true);
  let visible = false;
  let online = true;
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => !visible);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  const requestLock = vi.fn(
    (
      _name: string,
      _options: LockOptions,
      callback: (lock: object) => Promise<void>,
    ) => callback({}),
  );
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: requestLock },
  });
  connect.mockResolvedValue({ accountId: "test-account" });
  const requestAccessToken = vi.fn();
  vi.stubGlobal("google", {
    accounts: {
      oauth2: {
        initTokenClient: (configuration: {
          callback: (credential: unknown) => void;
        }) => ({
          requestAccessToken() {
            requestAccessToken();
            configuration.callback({
              access_token: "synthetic-token",
              expires_in: 3_600,
              scope: "https://www.googleapis.com/auth/drive.file",
            });
          },
        }),
      },
    },
  });
  const panel = document.querySelector<HTMLDetailsElement>("#drive-panel")!;
  const connectButton =
    panel.querySelector<HTMLButtonElement>("#drive-connect")!;
  const status = panel.querySelector<HTMLElement>("#drive-status")!;
  const activity = vi.fn<(activity?: DriveSyncActivity) => void>();
  const refresh = vi.fn();
  const notify = vi.fn<(notice?: DrivePanelNotice) => void>();
  const controller = startDriveController(
    panel,
    "synthetic-client",
    refresh,
    notify,
    activity,
  );
  await vi.waitFor(() => expect(connectButton.disabled).toBe(false));
  connectButton.click();
  await vi.waitFor(() =>
    expect(status.textContent).toBe("Connecté à Google Drive."),
  );
  visible = true;
  return {
    controller,
    panel,
    status,
    activity,
    refresh,
    notify,
    requestAccessToken,
    requestLock,
    expireCredential() {
      now += 3_600_001;
    },
    goOffline() {
      online = false;
      window.dispatchEvent(new Event("offline"));
    },
  };
}

interface SyncFixtureOptions {
  localChanged: () => void;
  downloadActivity: (active: boolean) => void;
  editionInstalled: () => void;
  progressApplied: () => void;
}

it("updates the activity and catalogue before the automatic exchange is complete", async () => {
  let options!: SyncFixtureOptions;
  let complete!: (result: { changed: boolean; conflicts: number }) => void;
  synchronizeAll.mockImplementation(
    (_connection, callbacks: SyncFixtureOptions) => {
      options = callbacks;
      return new Promise((resolve) => {
        complete = resolve;
      });
    },
  );
  const { controller, activity, refresh, status } =
    await connectedSyncFixture();
  try {
    controller.refreshLocal();
    await vi.waitFor(() => expect(synchronizeAll).toHaveBeenCalledOnce());
    expect(activity).toHaveBeenLastCalledWith("synchronizing");
    options.downloadActivity(true);
    expect(activity).toHaveBeenLastCalledWith("downloading");
    options.localChanged();
    options.editionInstalled();
    expect(refresh).toHaveBeenCalledOnce();
    options.progressApplied();
    expect(refresh).toHaveBeenCalledTimes(2);
    options.downloadActivity(false);
    expect(activity).toHaveBeenLastCalledWith("synchronizing");
    complete({ changed: true, conflicts: 0 });
    await vi.waitFor(() =>
      expect(activity).toHaveBeenLastCalledWith(undefined),
    );
    expect(status.textContent).toBe(
      "Bibliothèque et progression synchronisées.",
    );
    expect(refresh).toHaveBeenCalledTimes(3);
  } finally {
    complete?.({ changed: false, conflicts: 0 });
    await controller.settleForUpdate();
  }
});

it("confirme le rangement et le sérialise avec les synchronisations", async () => {
  hasRootFiles.mockResolvedValue(true);
  vi.spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  const { controller, panel, requestLock, activity, status } =
    await connectedSyncFixture();
  const button = panel.querySelector<HTMLButtonElement>("#drive-organize")!;
  try {
    organizeFiles.mockResolvedValue(45);
    button.click();
    expect(requestLock).not.toHaveBeenCalled();
    expect(organizeFiles).not.toHaveBeenCalled();
    button.click();
    await vi.waitFor(() =>
      expect(status.textContent).toBe("45 fichiers Blacture déplacés."),
    );
    expect(button.hidden).toBe(true);
    expect(requestLock).toHaveBeenCalledExactlyOnceWith(
      "blacture-drive",
      { signal: expect.any(AbortSignal) },
      expect.any(Function),
    );
    expect(organizeFiles).toHaveBeenCalledExactlyOnceWith({
      token: "synthetic-token",
      signal: expect.any(AbortSignal),
    });
    expect(activity.mock.calls).toEqual([["organizing"], [undefined]]);
  } finally {
    await controller.settleForUpdate();
  }
});

it("starts an immediate manual exchange and queues behind another tab with one request", async () => {
  let releaseLock: (() => void) | undefined;
  let complete!: (result: { changed: boolean; conflicts: number }) => void;
  synchronizeAll.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const { controller, panel, activity, requestAccessToken, requestLock } =
    await connectedSyncFixture();
  requestLock.mockImplementationOnce(
    (_name, _options, callback) =>
      new Promise((resolve) => {
        releaseLock = () => {
          releaseLock = undefined;
          resolve(callback({}));
        };
      }),
  );
  const button = panel.querySelector<HTMLButtonElement>("#drive-sync-now")!;
  try {
    controller.refreshLocal();
    expect(requestLock).not.toHaveBeenCalled();
    expect(button.hidden).toBe(false);
    button.click();
    expect(requestLock).toHaveBeenCalledExactlyOnceWith(
      "blacture-drive",
      { signal: expect.any(AbortSignal) },
      expect.any(Function),
    );
    expect(button.getAttribute("aria-disabled")).toBe("true");
    button.click();
    expect(requestLock).toHaveBeenCalledOnce();
    expect(synchronizeAll).not.toHaveBeenCalled();
    releaseLock!();
    await vi.waitFor(() => expect(synchronizeAll).toHaveBeenCalledOnce());
    expect(requestAccessToken).toHaveBeenCalledOnce();
    expect(activity).toHaveBeenLastCalledWith("synchronizing");
    complete({ changed: false, conflicts: 0 });
    await vi.waitFor(() =>
      expect(button.hasAttribute("aria-disabled")).toBe(false),
    );
    expect(activity).toHaveBeenLastCalledWith(undefined);
    expect(requestLock).toHaveBeenCalledOnce();
  } finally {
    releaseLock?.();
    complete?.({ changed: false, conflicts: 0 });
    await controller.settleForUpdate();
  }
});

it.each(["offline", "failure"] as const)(
  "clears activity when a manual exchange ends through %s",
  async (reason) => {
    let rejectExchange!: (reason: unknown) => void;
    synchronizeAll.mockImplementation(
      ({ auth }: { auth: DriveAuthorization }) =>
        new Promise((_resolve, reject) => {
          rejectExchange = reject;
          auth.signal?.addEventListener(
            "abort",
            () => reject(auth.signal?.reason),
            { once: true },
          );
        }),
    );
    const { controller, panel, activity, notify, goOffline } =
      await connectedSyncFixture();
    const button = panel.querySelector<HTMLButtonElement>("#drive-sync-now")!;
    try {
      button.click();
      await vi.waitFor(() => expect(synchronizeAll).toHaveBeenCalledOnce());
      expect(activity).toHaveBeenLastCalledWith("synchronizing");
      if (reason === "offline") goOffline();
      else rejectExchange(new Error("synthetic failure"));
      await vi.waitFor(() =>
        expect(activity).toHaveBeenLastCalledWith(undefined),
      );
      expect(notify.mock.lastCall?.[0]?.message).toMatch(
        reason === "offline" ? /Hors ligne/u : /Synchronisation impossible/u,
      );
      expect(button.disabled).toBe(reason === "offline");
    } finally {
      await controller.settleForUpdate();
    }
  },
);

it("keeps authorization explicit when the token expires before a manual exchange", async () => {
  const {
    controller,
    panel,
    activity,
    notify,
    requestAccessToken,
    requestLock,
    expireCredential,
  } = await connectedSyncFixture();
  const button = panel.querySelector<HTMLButtonElement>("#drive-sync-now")!;
  try {
    expireCredential();
    button.click();
    expect(synchronizeAll).not.toHaveBeenCalled();
    expect(requestLock).not.toHaveBeenCalled();
    expect(requestAccessToken).toHaveBeenCalledOnce();
    expect(activity).not.toHaveBeenCalled();
    expect(button.hidden).toBe(true);
    expect(notify.mock.lastCall?.[0]?.message).toContain(
      "Reprenez la connexion",
    );
    expect(panel.querySelector("#drive-connect")?.textContent).toContain(
      "Reprendre la connexion",
    );
  } finally {
    await controller.settleForUpdate();
  }
});
