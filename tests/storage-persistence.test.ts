import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startStoragePersistence } from "../src/storage-persistence";

const active = "Stockage persistant activé.";
const denied = "Le navigateur n’a pas accordé le stockage persistant.";
const awaitingImport = "Stockage persistant non activé.";
const cleanups: (() => void)[] = [];

beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.unstubAllGlobals();
});

function setup(storage: Partial<StorageManager> | undefined) {
  vi.stubGlobal("navigator", { storage });
  const status = document.createElement("p");
  const notify = vi.fn<Parameters<typeof startStoragePersistence>[1]>();
  const controller = startStoragePersistence(status, notify);
  cleanups.push(controller.dispose);
  return { ...controller, status, notify };
}

it("vérifie d’abord l’autorisation et attend un premier ouvrage avant de la demander", async () => {
  const persisted = vi.fn().mockResolvedValue(false);
  const persist = vi.fn(async () => {
    persisted.mockResolvedValue(true);
    return true;
  });
  const view = setup({ persisted, persist });
  view.libraryChanged(false);
  await vi.waitFor(() => expect(view.status.textContent).toBe(awaitingImport));
  expect(persisted).toHaveBeenCalledOnce();
  expect(persist).not.toHaveBeenCalled();

  expect(view.libraryChanged(true)).toBeUndefined();
  view.libraryChanged(true);
  await vi.waitFor(() => expect(view.status.textContent).toBe(active));
  expect(persist).toHaveBeenCalledOnce();
  expect(persisted.mock.invocationCallOrder[0]).toBeLessThan(
    persist.mock.invocationCallOrder[0]!,
  );
  expect(persisted.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
    persist.mock.invocationCallOrder[0]!,
  );
});

it("demande une seule fois le stockage pour une bibliothèque déjà remplie au lancement", async () => {
  const persisted = vi.fn().mockResolvedValue(false);
  const persist = vi.fn().mockResolvedValue(false);
  const first = setup({ persisted, persist });
  const second = setup({ persisted, persist });
  first.libraryChanged(true);
  second.libraryChanged(true);
  await vi.waitFor(() => {
    expect(first.status.textContent).toBe(denied);
    expect(second.status.textContent).toBe(awaitingImport);
  });
  expect(persist).toHaveBeenCalledOnce();
});

it("vérifie en revenant au premier plan le stockage accordé par un autre onglet", async () => {
  const persisted = vi.fn().mockResolvedValue(false);
  let finish!: (granted: boolean) => void;
  const permission = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  const persist = vi.fn(() => permission);
  const first = setup({ persisted, persist });
  const second = setup({ persisted, persist });
  first.libraryChanged(true);
  second.libraryChanged(true);
  await vi.waitFor(() =>
    expect(second.notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: awaitingImport }),
    ),
  );
  persisted.mockResolvedValue(true);
  finish(true);
  await vi.waitFor(() => expect(first.status.textContent).toBe(active));
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(second.status.textContent).toBe(active));
  expect(second.notify).toHaveBeenLastCalledWith();
  expect(persist).toHaveBeenCalledOnce();
});

it("reconnaît l’autorisation déjà accordée sans demander ni signaler de problème", async () => {
  const persist = vi.fn().mockResolvedValue(true);
  const view = setup({ persisted: vi.fn().mockResolvedValue(true), persist });
  view.libraryChanged(true);
  await vi.waitFor(() => expect(view.status.textContent).toBe(active));
  expect(persist).not.toHaveBeenCalled();
  expect(view.notify).toHaveBeenLastCalledWith();
});

it("propose de réessayer après un refus et conserve l’unicité après rechargement", async () => {
  const persisted = vi.fn().mockResolvedValue(false);
  const persist = vi.fn().mockResolvedValue(false);
  const first = setup({ persisted, persist });
  first.libraryChanged(true);
  await vi.waitFor(() => expect(first.status.textContent).toBe(denied));
  first.dispose();

  const reopened = setup({ persisted, persist });
  reopened.libraryChanged(true);
  await vi.waitFor(() =>
    expect(reopened.status.textContent).toBe(awaitingImport),
  );
  expect(persist).toHaveBeenCalledOnce();
  const notice = reopened.notify.mock.lastCall?.[0];
  expect(notice?.message).toBe(awaitingImport);
  persist.mockImplementationOnce(async () => {
    persisted.mockResolvedValue(true);
    return true;
  });
  notice!.retry();
  notice!.retry();
  await vi.waitFor(() => expect(reopened.status.textContent).toBe(active));
  expect(persist).toHaveBeenCalledTimes(2);
  expect(reopened.notify).toHaveBeenLastCalledWith();
});

it("signale un échec et confirme l’état sans prendre la réponse de la demande pour preuve", async () => {
  const persisted = vi.fn().mockResolvedValue(false);
  const persist = vi
    .fn()
    .mockRejectedValueOnce(new Error("indisponible"))
    .mockResolvedValue(true);
  const view = setup({ persisted, persist });
  view.libraryChanged(true);
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("impossible"),
  );
  view.notify.mock.lastCall?.[0]?.retry();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("non confirmé"),
  );
  expect(view.notify.mock.lastCall?.[0]?.retry).toEqual(expect.any(Function));
});

it("informe sans action si le navigateur ne propose pas la persistance", async () => {
  const view = setup(undefined);
  view.libraryChanged(true);
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("ne propose pas"),
  );
  expect(view.notify).toHaveBeenLastCalledWith();
});
