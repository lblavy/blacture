import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import page from "../index.html?raw";
import {
  bindDriveAccount,
  readDriveBinding,
  readDriveEnablement,
  setDriveAutomaticReconnect,
  setDriveEnabled,
} from "../src/storage";
import { startDriveController } from "../src/sync/drive-controller";
import type { DrivePanelNotice } from "../src/sync/drive-panel";
import type { DriveAuthorization } from "../src/sync/drive-transport";

const { connect, synchronizeAll, hasPendingDriveProgress } = vi.hoisted(() => ({
  connect:
    vi.fn<(auth: DriveAuthorization) => Promise<{ accountId: string }>>(),
  synchronizeAll: vi.fn(),
  hasPendingDriveProgress: vi.fn<(accountId: string) => Promise<boolean>>(),
}));
vi.mock("../src/sync/drive-library", () => ({
  createDriveLibrary: () => ({ connect, synchronizeAll }),
}));
vi.mock("../src/storage", async (original) => ({
  ...(await original<typeof import("../src/storage")>()),
  hasPendingDriveProgress,
}));

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetAllMocks();
  hasPendingDriveProgress.mockResolvedValue(false);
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

it("keeps confirmed local progress visible while disconnected, resumes in one gesture, and clears only after acknowledgement", async () => {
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
  expect(currentNotice()).toMatchObject({ progressPending: true });
  expect(currentNotice()).not.toHaveProperty("resume");
  confirmUpload();
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith());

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
  panel.querySelector<HTMLButtonElement>("#drive-disconnect")!.click();
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith());
  online = true;
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(new Event("focus"));
  expect(notify).toHaveBeenLastCalledWith();
  await controller.settleForUpdate();
});
