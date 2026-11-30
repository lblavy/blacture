import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  decodeBookmarkSnapshot,
  encodeBookmarkSnapshot,
  maxBookmarkClock,
  mergeBookmarkRecords,
  resolveBookmark,
  type Bookmark,
  type BookmarkRecord,
} from "../src/domain/bookmarks";
import { importMarkdown } from "../src/import";
import {
  acknowledgeBookmarkSync,
  addBookmark,
  bindDriveAccount,
  exportBookBackup,
  exportPreviousEdition,
  hasPendingDriveProgress,
  mergeRemoteBookmarks,
  readBookmarks,
  readBookmarkSyncState,
  readManifest,
  readReadingIndex,
  removeBookmark,
  removeLocalEdition,
  replaceEdition,
  restoreBookBackup,
  saveEdition,
} from "../src/storage";

async function importGarden(text = "La mare reflète les arbres.") {
  return importMarkdown(`# Jardin {#jardin}\n\n${text}`);
}

const garden = await importGarden();
const first = garden.fragments[0]!;
const target = {
  editionId: garden.editionId,
  sectionId: first.sectionId,
  title: "Jardin",
  excerpt: "La mare reflète les arbres.",
  position: { fragmentId: first.id, blockId: first.blockIds[1]! },
};

function active(records: readonly BookmarkRecord[]) {
  return records.filter((entry) => !entry.deleted);
}

it("borne l’union de deux registres distants bien formés", () => {
  const record = (number: number): BookmarkRecord => ({
    id: number.toString(16).padStart(64, "0"),
    deviceId: "replica",
    clock: 1,
    deleted: true,
  });
  const full = Array.from({ length: 4096 }, (_, index) => record(index));
  const separate = [record(4096)];
  expect(() => encodeBookmarkSnapshot(garden.workId, full)).not.toThrow();
  expect(() => mergeBookmarkRecords(full, separate)).toThrow(/signets/u);
});

async function resetDatabase() {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("blacture-library");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

describe("signets stockés par ouvrage", () => {
  beforeEach(resetDatabase);

  it("ajoute une fois même en parallèle, puis conserve une suppression synchronisable", async () => {
    await saveEdition(garden);
    await Promise.all([
      addBookmark(garden.workId, target),
      addBookmark(garden.workId, target),
    ]);
    const [bookmark] = active(await readBookmarks(garden.workId));
    expect(bookmark).toMatchObject(target);
    expect(active(await readBookmarks(garden.workId))).toHaveLength(1);
    await removeBookmark(garden.workId, bookmark!.id);
    expect(await readBookmarks(garden.workId)).toEqual([
      {
        id: bookmark!.id,
        deviceId: bookmark!.deviceId,
        clock: 2,
        deleted: true,
      },
    ]);
    await mergeRemoteBookmarks(garden.workId, [bookmark!]);
    expect(active(await readBookmarks(garden.workId))).toEqual([]);
  });

  it("ignore un accusé dépassé sans signaler une modification locale lors d’un merge distant", async () => {
    await saveEdition(garden);
    await bindDriveAccount("compte-test");
    const [bookmark] = active(await addBookmark(garden.workId, target));
    const { pendingClock: started } = await readBookmarkSyncState(
      garden.workId,
    );
    expect(await hasPendingDriveProgress("compte-test")).toBe(true);
    await removeBookmark(garden.workId, bookmark!.id);
    await acknowledgeBookmarkSync(garden.workId, started!);
    expect(await hasPendingDriveProgress("compte-test")).toBe(true);
    const { pendingClock: current } = await readBookmarkSyncState(
      garden.workId,
    );
    await acknowledgeBookmarkSync(garden.workId, current!);
    await mergeRemoteBookmarks(garden.workId, [
      { ...bookmark!, deviceId: "replica", clock: 3 },
    ]);
    expect(await hasPendingDriveProgress("compte-test")).toBe(false);
    expect(active(await readBookmarks(garden.workId))).toHaveLength(1);
  });

  it("laisse supprimer un signet dont le compteur distant est maximal et créer un autre signet", async () => {
    await saveEdition(garden);
    const [bookmark] = active(await addBookmark(garden.workId, target));
    await mergeRemoteBookmarks(garden.workId, [
      { ...bookmark!, deviceId: "replica", clock: maxBookmarkClock },
    ]);
    await removeBookmark(garden.workId, bookmark!.id);
    expect(active(await readBookmarks(garden.workId))).toEqual([]);
    await addBookmark(garden.workId, {
      ...target,
      position: { fragmentId: first.id },
    });
    expect(active(await readBookmarks(garden.workId))).toHaveLength(1);
  });

  it("retrouve un bloc stable d’une édition révisée et laisse le signet supprimable s’il disparaît", async () => {
    const entry = await saveEdition(garden);
    const [bookmark] = active(await addBookmark(garden.workId, target));
    const next = await importGarden(
      "Une branche bouge.\n\nLa mare reflète les arbres.",
    );
    const replaced = await replaceEdition(entry.key, next);
    const manifest = (await readManifest(replaced.key))!;
    const index = await readReadingIndex(replaced.key, manifest);
    expect(resolveBookmark(bookmark!, manifest.editionId, index)).toEqual(
      target.position,
    );
    expect((await exportPreviousEdition(replaced.key))?.bookmarks).toEqual([
      bookmark,
    ]);
    const missing = await importGarden("Un chemin mène à la clairière.");
    const result = await replaceEdition(replaced.key, missing);
    const updated = (await readManifest(result.key))!;
    expect(
      resolveBookmark(
        bookmark!,
        updated.editionId,
        await readReadingIndex(result.key, updated),
      ),
    ).toBeUndefined();
    expect(await readBookmarks(garden.workId)).toEqual([bookmark]);
    await removeBookmark(garden.workId, bookmark!.id);
    expect(active(await readBookmarks(garden.workId))).toEqual([]);
  });

  it("n’associe pas un bloc répété de l’édition originale à une occurrence devenue unique", async () => {
    const duplicated = await importGarden(
      `${target.excerpt}\n\n${target.excerpt}`,
    );
    const source = await saveEdition(duplicated);
    const [bookmark] = active(
      await addBookmark(duplicated.workId, {
        ...target,
        editionId: duplicated.editionId,
        position: {
          fragmentId: duplicated.fragments[0]!.id,
          blockId: duplicated.fragments[0]!.blockIds[1]!,
        },
      }),
    );
    const candidate = await replaceEdition(source.key, garden);
    const manifest = (await readManifest(candidate.key))!;
    expect(
      resolveBookmark(
        bookmark!,
        manifest.editionId,
        await readReadingIndex(candidate.key, manifest),
      ),
    ).toBeUndefined();
  });

  it("restaure les signets depuis une sauvegarde et ne recrée pas le registre après retrait local", async () => {
    const entry = await saveEdition(garden);
    const records = await addBookmark(garden.workId, target);
    const archive = await exportBookBackup(entry.key);
    expect(archive.bookmarks).toEqual(records);
    const { pendingClock: prior } = await readBookmarkSyncState(garden.workId);
    await removeLocalEdition(entry.key);
    await mergeRemoteBookmarks(garden.workId, records);
    expect(await readBookmarkSyncState(garden.workId)).toEqual({ records: [] });
    await restoreBookBackup(archive);
    expect(await readBookmarks(garden.workId)).toEqual(records);
    await acknowledgeBookmarkSync(garden.workId, prior!);
    expect(
      (await readBookmarkSyncState(garden.workId)).pendingClock,
    ).toBeGreaterThan(prior!);
  });
});

describe("instantanés de signets échangés avec Drive", () => {
  const a: Bookmark = {
    ...target,
    deleted: false,
    id: "a".repeat(64),
    deviceId: "apparatus-a",
    clock: 1,
  };
  const b: BookmarkRecord = {
    deleted: true,
    id: "b".repeat(64),
    deviceId: "apparatus-b",
    clock: 2,
  };

  it("encode dans un ordre canonique et refuse les instantanés d’un autre ouvrage", () => {
    const encoded = encodeBookmarkSnapshot(garden.workId, [b, a]);
    expect(encoded).toEqual(encodeBookmarkSnapshot(garden.workId, [a, b]));
    expect(decodeBookmarkSnapshot(encoded, garden.workId)).toEqual([a, b]);
    expect(() => decodeBookmarkSnapshot(encoded, "autre-ouvrage")).toThrow();
    expect(() =>
      decodeBookmarkSnapshot(new Uint8Array(768_001), garden.workId),
    ).toThrow();
  });

  it("converge sur une suppression concurrente et sur les ajouts répliqués dans n’importe quel ordre", () => {
    const deletion: BookmarkRecord = { ...b, id: a.id, clock: a.clock };
    expect(mergeBookmarkRecords([a], [deletion])).toEqual([deletion]);
    expect(mergeBookmarkRecords([deletion], [a])).toEqual([deletion]);
    const other = { ...a, deviceId: "appareillage-distinct" };
    expect(mergeBookmarkRecords([other], [a])).toEqual(
      mergeBookmarkRecords([a], [other]),
    );
    const replica = { ...a, excerpt: "Autre extrait" };
    expect(mergeBookmarkRecords([replica], [a])).toEqual(
      mergeBookmarkRecords([a], [replica]),
    );
  });

  it("refuse des horloges, des repères et des textes falsifiés ou trop longs", () => {
    const encoder = new TextEncoder();
    for (const change of [
      { clock: 0 },
      { clock: Number.MAX_SAFE_INTEGER },
      { excerpt: "x".repeat(4000) },
      { position: { blockId: "sans-fragment" } },
      { id: "__proto__" },
    ]) {
      const bad = {
        schemaVersion: 1,
        workId: garden.workId,
        records: [{ ...a, ...change }],
      };
      expect(() =>
        decodeBookmarkSnapshot(
          encoder.encode(JSON.stringify(bad)),
          garden.workId,
        ),
      ).toThrow();
    }
  });
});
