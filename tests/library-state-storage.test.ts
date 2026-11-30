import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { importMarkdown } from "../src/import";
import {
  WorkDeletedError,
  acknowledgeLibraryChanges,
  addBookmark,
  bindDriveAccount,
  deleteBookEverywhere,
  exportBookBackup,
  exportPreviousEdition,
  hasPendingDriveProgress,
  listBooks,
  mergeRemoteBookmarks,
  mergeRemoteLibraryChanges,
  readBookmarks,
  readDriveProgressCursor,
  readDriveSelections,
  readLibraryChanges,
  readLibraryDriveDigests,
  readManifest,
  readProgress,
  removeLocalEdition,
  replaceEdition,
  restoreBookBackup,
  saveEdition,
  trackDriveEdition,
  updateProgress,
  writeDriveProgressCursor,
  writeLibraryDriveDigests,
} from "../src/storage";

const garden = await importMarkdown("# Jardin\n\nLa mare reflète les arbres.");
const shore = await importMarkdown(
  "# Rivage\n\nLes vagues baignent les rochers.",
);
const fragment = garden.fragments[0]!;
const position = { fragmentId: fragment.id };
const gardenDeleted = { kind: "delete", workId: garden.workId } as const;
const account = "compte-test";

async function resetDatabase() {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("blacture-library");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function useOldStore<T>(
  name: "catalog" | "manifests",
  run: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const opened = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("blacture-library", 5);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = opened.transaction(name, "readwrite");
      const request = run(tx.objectStore(name));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    opened.close();
  }
}

async function consult(key: string) {
  await updateProgress(
    key,
    (state) => ({
      state: { ...state, last: position },
      summary: { status: "unstarted", percent: 0, hasLast: true },
    }),
    { markConsulted: true },
  );
}

async function bookmark() {
  const [record] = await addBookmark(garden.workId, {
    editionId: garden.editionId,
    sectionId: fragment.sectionId,
    position,
    title: "Jardin",
    excerpt: "La mare reflète les arbres.",
  });
  return record!;
}

describe("bibliothèque commune dans IndexedDB", () => {
  beforeEach(resetDatabase);

  it("enregistre une consultation même en rouvrant la même position et protège la nouvelle écriture d’un vieil acquittement", async () => {
    await bindDriveAccount(account);
    const { key } = await saveEdition(garden);
    await consult(key);
    const { pending: before } = await readLibraryChanges();
    expect(await hasPendingDriveProgress(account)).toBe(true);
    await consult(key);
    await acknowledgeLibraryChanges(before);
    const { records, pending } = await readLibraryChanges();
    expect(records).toEqual(pending);
    expect(pending).toEqual([
      { kind: "visit", workId: garden.workId, at: expect.any(Number) },
    ]);
    expect(pending[0]).not.toEqual(before[0]);
    expect(await listBooks()).toMatchObject([
      { consultedAt: expect.any(Number) },
    ]);
    await acknowledgeLibraryChanges(pending);
    expect(await hasPendingDriveProgress(account)).toBe(false);
  });

  it("projette une consultation distante sans créer d’envoi local et la conserve après remplacement", async () => {
    const remote = { kind: "visit", workId: garden.workId, at: 100 } as const;
    expect(await mergeRemoteLibraryChanges([remote])).toBe(true);
    const { key } = await saveEdition(garden);
    expect(await listBooks()).toMatchObject([{ consultedAt: remote.at }]);
    expect(await readLibraryChanges()).toEqual({
      records: [remote],
      pending: [],
    });
    const { key: revised } = await replaceEdition(key, shore);
    expect(await listBooks()).toMatchObject([
      { key: revised, consultedAt: remote.at },
    ]);
    expect(await mergeRemoteLibraryChanges([remote])).toBe(false);
  });

  it("supprime atomiquement l’ouvrage, son signet, la sauvegarde et le suivi sans toucher à l’autre ouvrage", async () => {
    await bindDriveAccount(account);
    const { key } = await saveEdition(garden);
    const other = await saveEdition(
      await importMarkdown("# Phare\n\nLes feux scintillent."),
    );
    await consult(key);
    const obsoleteBookmark = await bookmark();
    const { key: revised } = await replaceEdition(key, shore);
    await trackDriveEdition(account, revised);
    await writeDriveProgressCursor(account, revised, {
      sentThrough: 0,
      pendingThrough: 1,
    });
    expect(await exportPreviousEdition(revised)).toBeDefined();

    expect(await deleteBookEverywhere(revised)).toBe(true);

    expect(await listBooks()).toEqual([other]);
    expect(await readManifest(revised)).toBeUndefined();
    expect(await exportPreviousEdition(revised)).toBeUndefined();
    expect((await readProgress(revised)).last).toBeUndefined();
    expect(await readDriveProgressCursor(account, revised)).toEqual({
      sentThrough: 0,
    });
    expect(await readDriveSelections(account)).toEqual([]);
    expect(await readBookmarks(garden.workId)).toEqual([]);
    await expect(
      mergeRemoteBookmarks(garden.workId, [obsoleteBookmark]),
    ).resolves.toEqual([]);
    expect(await readLibraryChanges()).toEqual({
      records: [gardenDeleted],
      pending: [gardenDeleted],
    });
    expect(await hasPendingDriveProgress(account)).toBe(true);
  });

  it("applique une suppression distante une fois et empêche une vieille copie ou sauvegarde de ressusciter", async () => {
    const { key } = await saveEdition(garden);
    const backup = await exportBookBackup(key);
    expect(await mergeRemoteLibraryChanges([gardenDeleted])).toBe(true);
    expect(await mergeRemoteLibraryChanges([gardenDeleted])).toBe(false);
    expect(await listBooks()).toEqual([]);
    expect(await readLibraryChanges()).toEqual({
      records: [gardenDeleted],
      pending: [],
    });
    await expect(saveEdition(garden, undefined, true)).rejects.toBeInstanceOf(
      WorkDeletedError,
    );
    await expect(restoreBookBackup(backup)).rejects.toBeInstanceOf(
      WorkDeletedError,
    );
    const obsolete = { kind: "visit", workId: garden.workId, at: 999 } as const;
    expect(await mergeRemoteLibraryChanges([obsolete])).toBe(false);
    expect(await listBooks()).toEqual([]);
  });

  it("refuse une commande restée ouverte sur une édition déjà remplacée ou annulée", async () => {
    const { key } = await saveEdition(garden);
    const { key: revised } = await replaceEdition(key, shore);
    await expect(deleteBookEverywhere(key)).rejects.toThrow(/changé/u);
    await expect(
      deleteBookEverywhere(revised, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await listBooks()).toMatchObject([{ key: revised }]);
    expect(await readLibraryChanges()).toEqual({ records: [], pending: [] });
  });

  it("applique ensemble plusieurs retraits reçus et ignore leurs anciennes consultations locales", async () => {
    await bindDriveAccount(account);
    const first = await saveEdition(garden);
    const second = await saveEdition(shore);
    await consult(first.key);
    await trackDriveEdition(account, first.key);
    await trackDriveEdition(account, second.key);
    const remote = [
      gardenDeleted,
      { kind: "delete", workId: shore.workId } as const,
    ];
    expect(await mergeRemoteLibraryChanges(remote)).toBe(true);
    expect(await listBooks()).toEqual([]);
    expect(await readDriveSelections(account)).toEqual([]);
    expect(await hasPendingDriveProgress(account)).toBe(false);
    expect((await readLibraryChanges()).records).toHaveLength(2);
  });

  it("laisse un retrait B08 redevenir disponible sans le propager comme suppression", async () => {
    const { key } = await saveEdition(garden);
    await removeLocalEdition(key);
    expect(await readLibraryChanges()).toEqual({ records: [], pending: [] });
    expect((await saveEdition(garden, undefined, true)).key).toBe(key);
  });

  it("limite la suppression au profil jamais associé et peut récupérer un livre lors de la première connexion", async () => {
    const { key } = await saveEdition(garden);
    await consult(key);
    expect(await deleteBookEverywhere(key)).toBe(false);
    expect(await listBooks()).toEqual([]);
    expect(await readLibraryChanges()).toEqual({ records: [], pending: [] });
    await bindDriveAccount(account);
    expect(await hasPendingDriveProgress(account)).toBe(false);
    expect((await saveEdition(garden, undefined, true)).key).toBe(key);
  });

  it("masque et élimine une vieille copie écrite par un ancien onglet après réception de la suppression", async () => {
    const entry = await saveEdition(garden);
    const manifest = await readManifest(entry.key);
    await mergeRemoteLibraryChanges([gardenDeleted]);
    await useOldStore("catalog", (store) => store.add(entry, entry.key));
    await useOldStore("manifests", (store) => store.add(manifest, entry.key));
    expect(await listBooks()).toEqual([]);
    expect(await readManifest(entry.key)).toBeUndefined();
    expect(await mergeRemoteLibraryChanges([])).toBe(true);
    expect(
      await useOldStore("catalog", (store) => store.get(entry.key)),
    ).toBeUndefined();
    expect(
      await useOldStore("manifests", (store) => store.get(entry.key)),
    ).toBeUndefined();
    expect(await mergeRemoteLibraryChanges([])).toBe(false);
  });

  it("enregistre les empreintes vérifiées uniquement pour le compte associé", async () => {
    await bindDriveAccount(account);
    const digests = ["a".repeat(64), "b".repeat(64)];
    expect(await readLibraryDriveDigests(account)).toEqual([]);
    await writeLibraryDriveDigests(account, digests);
    await expect(writeLibraryDriveDigests("autre-compte", [])).rejects.toThrow(
      /différent/u,
    );
    await expect(readLibraryDriveDigests("autre-compte")).rejects.toThrow(
      /différent/u,
    );
    await expect(
      readLibraryDriveDigests(account, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await readLibraryDriveDigests(account)).toEqual(digests);
  });
});
