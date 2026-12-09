import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  decodeBookArchive,
  encodeBookArchive,
} from "../src/backup/book-archive";
import {
  decodeBookmarkSnapshot,
  encodeBookmarkSnapshot,
  maxBookmarkClock,
  mergeBookmarkRecords,
  readBookmarkSnapshot,
  resolveBookmark,
  resolveBookmarkSelection,
  type Bookmark,
  type BookmarkRecord,
} from "../src/domain/bookmarks";
import { importMarkdown } from "../src/import";
import {
  acknowledgeBookmarkSync,
  addBookmark,
  bindDriveAccount,
  editBookmark,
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
  saveBookmarkAnnotation,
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
const range = {
  start: { fragmentId: first.id, blockId: first.blockIds[1]!, offset: 3 },
  end: { fragmentId: first.id, blockId: first.blockIds[1]!, offset: 7 },
  quote: "mare",
};
const selectionTarget = { ...target, selection: range };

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

  it("combine les actions locales sur une même sélection et conserve le signet simple distinct", async () => {
    const { key } = await saveEdition(garden);
    await addBookmark(garden.workId, target);
    await Promise.all([
      saveBookmarkAnnotation(key, selectionTarget, { highlighted: true }),
      saveBookmarkAnnotation(key, selectionTarget, {
        toReview: true,
        note: "À relire",
      }),
    ]);
    const records = active(await readBookmarks(garden.workId));
    const annotation = records.find(({ selection }) => selection)!;
    expect(records).toHaveLength(2);
    expect(annotation).toMatchObject({
      selection: range,
      highlighted: true,
      toReview: true,
      note: "À relire",
    });
    const changed = await editBookmark(garden.workId, annotation.id, {
      highlighted: false,
      note: "",
    });
    expect(changed.find(({ id }) => id === annotation.id)).toMatchObject({
      highlighted: false,
      toReview: true,
      note: "",
    });
    expect(
      await editBookmark(garden.workId, annotation.id, { note: "" }),
    ).toEqual(changed);
  });

  it("conserve l’ancre et les propriétés lors d’une sauvegarde puis réutilise le même identifiant sur l’édition révisée", async () => {
    const { key } = await saveEdition(garden);
    const [annotation] = active(
      await saveBookmarkAnnotation(key, selectionTarget, {
        highlighted: true,
        note: "Extrait",
      }),
    );
    const archive = await decodeBookArchive(
      await encodeBookArchive(await exportBookBackup(key)),
    );
    await removeLocalEdition(key);
    await restoreBookBackup(archive);
    expect(await readBookmarks(garden.workId)).toEqual([annotation]);

    const next = await importGarden(
      "Une branche bouge.\n\nLa mare reflète les arbres.",
    );
    const revised = await replaceEdition(key, next);
    const manifest = (await readManifest(revised.key))!;
    const index = await readReadingIndex(revised.key, manifest);
    const resolved = resolveBookmarkSelection(
      annotation!,
      manifest.editionId,
      index,
    )!;
    const records = await saveBookmarkAnnotation(
      revised.key,
      {
        ...selectionTarget,
        editionId: manifest.editionId,
        position: {
          fragmentId: resolved.start.fragmentId,
          blockId: resolved.start.blockId,
        },
        selection: resolved,
      },
      { toReview: true },
    );
    expect(active(records)).toMatchObject([
      {
        id: annotation!.id,
        highlighted: true,
        note: "Extrait",
        toReview: true,
      },
    ]);

    const missing = await importGarden("La mer reflète les arbres.");
    const updated = await replaceEdition(revised.key, missing);
    const changed = (await readManifest(updated.key))!;
    expect(
      resolveBookmarkSelection(
        active(records)[0]!,
        changed.editionId,
        await readReadingIndex(updated.key, changed),
      ),
    ).toBeUndefined();
  });

  it("fusionne des propriétés enrichies acquises hors ligne sur des appareils distincts", async () => {
    const { key } = await saveEdition(garden);
    const [a] = await saveBookmarkAnnotation(key, selectionTarget, {
      highlighted: true,
    });
    await resetDatabase();
    await saveEdition(garden);
    const [b] = await saveBookmarkAnnotation(key, selectionTarget, {
      toReview: true,
      note: "Un détail",
    });
    const [merged] = await mergeRemoteBookmarks(garden.workId, [a!]);
    expect(merged).toMatchObject({
      id: a!.id,
      highlighted: true,
      toReview: true,
      note: "Un détail",
    });
    expect(mergeBookmarkRecords([a!], [b!])).toEqual([merged]);
    expect(
      decodeBookmarkSnapshot(
        encodeBookmarkSnapshot(garden.workId, [merged!]),
        garden.workId,
      ),
    ).toEqual([merged]);
  });

  it("ne récupère pas l’ancienne note quand un signet supprimé est recréé", async () => {
    const { key } = await saveEdition(garden);
    const [old] = active(
      await saveBookmarkAnnotation(key, selectionTarget, {
        note: "Texte volontairement supprimé",
      }),
    );
    await removeBookmark(garden.workId, old!.id);
    const [recreated] = active(
      await saveBookmarkAnnotation(key, selectionTarget, {
        highlighted: true,
      }),
    );
    const [merged] = active(await mergeRemoteBookmarks(garden.workId, [old!]));
    expect(merged).toEqual(recreated);
    expect(merged?.note).toBeFalsy();
  });

  it("conserve l’annotation quand un ancien client republie la même révision sans ses champs", async () => {
    const { key } = await saveEdition(garden);
    const [initial] = await saveBookmarkAnnotation(key, selectionTarget, {
      highlighted: true,
    });
    const [annotated] = active(
      await editBookmark(garden.workId, initial!.id, {
        note: "Conserver cette note.",
      }),
    );
    const legacy: BookmarkRecord = {
      ...target,
      id: annotated!.id,
      clock: annotated!.clock,
      deviceId: annotated!.deviceId,
      deleted: false,
    };
    expect(mergeBookmarkRecords([annotated!], [legacy])).toEqual([annotated]);
    expect(mergeBookmarkRecords([legacy], [annotated!])).toEqual([annotated]);
  });

  it("fait primer une suppression sur plusieurs modifications concurrentes, puis autorise le réajout explicite", async () => {
    const { key } = await saveEdition(garden);
    const [original] = active(
      await saveBookmarkAnnotation(key, selectionTarget, {
        highlighted: true,
      }),
    );
    await editBookmark(garden.workId, original!.id, {
      note: "Ajout hors ligne",
    });
    const [edited] = active(
      await editBookmark(garden.workId, original!.id, { toReview: true }),
    );

    await resetDatabase();
    await saveEdition(garden);
    await mergeRemoteBookmarks(garden.workId, [original!]);
    const [deleted] = await removeBookmark(garden.workId, original!.id);
    expect(edited!.clock).toBeGreaterThan(deleted!.clock);
    expect(await mergeRemoteBookmarks(garden.workId, [edited!])).toEqual([
      deleted,
    ]);
    expect(mergeBookmarkRecords([edited!], [deleted!])).toEqual([deleted]);
    const [recreated] = active(
      await saveBookmarkAnnotation(key, selectionTarget, { toReview: true }),
    );
    expect(
      await mergeRemoteBookmarks(garden.workId, [edited!, deleted!]),
    ).toEqual([recreated]);
    expect(recreated?.note).toBeFalsy();
  });

  it.each([
    { ...range, quote: "x".repeat(10_001) },
    { ...range, quote: "  " },
    { ...range, start: { ...range.start, offset: -1 } },
    { ...range, start: { ...range.start, blockId: "autre" } },
    { ...range, end: { ...range.end, offset: 1 } },
    { ...range, end: { ...range.end, blockId: "absent" } },
    { ...range, end: { ...range.end, offset: 1_000 } },
    { ...range, quote: "faux" },
  ])("rejette une plage non valide ou non disponible", async (selection) => {
    const { key } = await saveEdition(garden);
    await expect(
      saveBookmarkAnnotation(
        key,
        { ...selectionTarget, selection },
        { highlighted: true },
      ),
    ).rejects.toThrow();
    expect(await readBookmarks(garden.workId)).toEqual([]);
  });

  it("sauvegarde une sélection qui débute dans un titre et se termine dans un autre fragment", async () => {
    const book = await importGarden(
      "La mare reflète les arbres.\n\n## Clairière\n\nLe jour s’ouvre.",
    );
    const { key } = await saveEdition(book);
    const [opening, following] = book.fragments;
    const selection = {
      start: {
        fragmentId: opening!.id,
        blockId: opening!.blockIds[0]!,
        offset: 0,
      },
      end: {
        fragmentId: following!.id,
        blockId: following!.blockIds[0]!,
        offset: 9,
      },
      quote: "Jardin\nLa mare reflète les arbres.Clairière",
    };
    const crossFragment = {
      ...target,
      editionId: book.editionId,
      sectionId: opening!.sectionId,
      position: {
        fragmentId: selection.start.fragmentId,
        blockId: selection.start.blockId,
      },
      selection,
    };
    const [annotation] = active(
      await saveBookmarkAnnotation(key, crossFragment, { highlighted: true }),
    );
    const index = await readReadingIndex(key, book);
    expect(
      resolveBookmarkSelection(annotation!, book.editionId, index),
    ).toEqual(selection);
    expect(
      resolveBookmarkSelection(annotation!, "autre-edition", index),
    ).toBeUndefined();
    await expect(
      saveBookmarkAnnotation(
        key,
        {
          ...crossFragment,
          selection: { ...selection, quote: "Un extrait différent" },
        },
        { toReview: true },
      ),
    ).rejects.toThrow(/texte du signet/u);
  });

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
        generation: 1,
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
      { ...bookmark!, deviceId: "bookmark-3:replica", clock: 3, generation: 3 },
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

  it.each([
    { generation: 0 },
    { generation: 2 },
    { highlighted: true },
    { highlighted: "oui", selection: range },
    { toReview: "oui" },
  ])(
    "rejette les métadonnées d’annotation incohérentes en réception",
    (patch) => {
      expect(() =>
        readBookmarkSnapshot(
          {
            schemaVersion: 1,
            workId: garden.workId,
            records: [{ ...a, ...patch }],
          },
          garden.workId,
        ),
      ).toThrow(/signets/u);
    },
  );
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
