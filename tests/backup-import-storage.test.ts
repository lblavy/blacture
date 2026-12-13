import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import {
  decodeEditionPackage,
  encodeEditionPackage,
} from "../src/sync/edition-package";
import {
  changeMode,
  FULL_COVERAGE,
  observeReading,
  READING_TIME_MS,
  resetReading,
  setLastConsultation,
  type ReadingPosition,
} from "../src/domain/progress";
import { importMarkdown } from "../src/import";
import {
  addBookmark,
  adoptDriveEdition,
  BackupDifferentEditionError,
  bindDriveAccount,
  exportBookBackup,
  exportPreviousEdition,
  hasPendingDriveProgress,
  indexFromBook,
  listBooks,
  mergeBookBackup,
  mergeRemoteBookmarks,
  readBookmarkSyncState,
  readBookmarks,
  readProgress,
  readRestoredProgressJournals,
  removeBookmark,
  replaceEdition,
  replaceWithBookBackup,
  restoreBookBackup,
  saveEdition,
  updateProgress,
  writeDriveProgressCursor,
  type BookBackupSnapshot,
} from "../src/storage";

const text =
  "# Jardin\n\nUne passerelle borde le canal.\n\n# Rivage\n\nUne lumière remonte le fleuve.";

async function fixture(markdown = text) {
  const book = await importMarkdown(markdown);
  const index = indexFromBook(book);
  const first = book.sections[0]!;
  const second = book.sections[1]!;
  const point = (section: typeof first) => {
    const fragmentId = section.fragmentIds[0]!;
    return { fragmentId, blockId: index.fragments[fragmentId]![0]!.id };
  };
  const left = point(first);
  const right = point(second);
  const snapshot = {
    book,
    events: [],
    progress: { observations: {}, modes: {} },
  } satisfies BookBackupSnapshot;
  return { book, index, first, second, left, right, snapshot };
}

beforeEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("blacture-library");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
});

async function locate(
  key: string,
  position: ReadingPosition,
  data: Awaited<ReturnType<typeof fixture>>,
) {
  await updateProgress(key, (state) => ({
    state: setLastConsultation(data.index, state, position),
    events: [{ kind: "visit", position }],
  }));
}

it("keeps a local reset when importing older eventless reading evidence", async () => {
  const { book, index, first, left, right, snapshot } = await fixture();
  const { key } = await saveEdition(book);
  const resetId = "1c072606-eb9e-4e50-8f05-d83787f5841d";
  await updateProgress(key, (state) => ({
    state: resetReading(index, state, first.id, resetId),
    events: [{ kind: "reset", scopeId: first.id, resetId }],
  }));
  const evidence = { elapsedMs: 2000, coverage: 3 };
  await mergeBookBackup(key, {
    ...snapshot,
    progress: {
      observations: { [left.blockId]: evidence, [right.blockId]: evidence },
      modes: {},
    },
  });
  expect((await readProgress(key)).observations).toEqual({
    [right.blockId]: evidence,
  });
  const { progress, events } = await exportBookBackup(key);
  expect(progress.resets).toEqual({ [first.id]: resetId });
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: "recover",
      samples: [{ unitId: right.blockId, ...evidence }],
    }),
  );
});

it.each(["merge", "replace"] as const)(
  "keeps a reset branch in automatic mode when %s restores legacy corrections",
  async (operation) => {
    const markdown = text.replace(
      "# Rivage",
      "## Canal\n\nUne écluse.\n\n# Rivage",
    );
    const { book, index, first, second } = await fixture(markdown);
    const { key } = await saveEdition(book);
    const resetId = "1c072606-eb9e-4e50-8f05-d83787f5841d";
    await updateProgress(key, (state) => ({
      state: resetReading(index, state, first.id, resetId),
      events: [{ kind: "reset", scopeId: first.id, resetId }],
    }));
    const incoming = await fixture(
      operation === "replace"
        ? `${markdown}\n\n# Estuaire\n\nUn paysage.`
        : markdown,
    );
    const independent = incoming.book.sections.find(
      ({ title }) => title === "Rivage",
    )!;
    const snapshot: BookBackupSnapshot = {
      ...incoming.snapshot,
      progress: {
        observations: {},
        modes: { [second.id]: "read", [independent.id]: "read" },
      },
    };
    const target =
      operation === "replace"
        ? (await replaceWithBookBackup(key, snapshot)).key
        : key;
    if (operation === "merge") await mergeBookBackup(key, snapshot);

    const progress = await readProgress(target);
    expect(progress.resets).toEqual({ [first.id]: resetId });
    expect(progress.modes).toEqual({
      [first.id]: "auto",
      [independent.id]: "read",
    });
  },
);

it("rejects a restored reset that has no matching event in the backup", async () => {
  const { first, snapshot } = await fixture();
  await expect(
    restoreBookBackup({
      ...snapshot,
      progress: {
        ...snapshot.progress,
        resets: { [first.id]: "1c072606-eb9e-4e50-8f05-d83787f5841d" },
      },
    }),
  ).rejects.toThrow(/journal/iu);
});

it.each([false, true])(
  "merges only the effective readings from an archive exported after a reset (reread: %s)",
  async (reread) => {
    const { book, first, left, right, snapshot } = await fixture();
    const { key } = await saveEdition(book);
    const resetId = "1c072606-eb9e-4e50-8f05-d83787f5841d";
    const evidence = { elapsedMs: 2000, coverage: 3 };
    const freshEvidence = { elapsedMs: 500, coverage: 4 };
    const expected = {
      [right.blockId]: evidence,
      ...(reread ? { [left.blockId]: freshEvidence } : {}),
    };
    const deviceId = "archived-reading-device";
    const archived: BookBackupSnapshot = {
      ...snapshot,
      progress: {
        observations: expected,
        modes: { [first.id]: "auto" },
        resets: { [first.id]: resetId },
      },
      events: [
        {
          kind: "observe",
          deviceId,
          clock: 1,
          samples: [
            { unitId: left.blockId, ...evidence },
            { unitId: right.blockId, ...evidence },
          ],
        },
        { kind: "reset", deviceId, clock: 2, scopeId: first.id, resetId },
        ...(reread
          ? [
              {
                kind: "observe" as const,
                deviceId,
                clock: 3,
                samples: [
                  {
                    unitId: left.blockId,
                    ...freshEvidence,
                    afterReset: resetId,
                  },
                ],
              },
            ]
          : []),
      ],
    };
    await mergeBookBackup(key, archived);
    const restored = await exportBookBackup(key);
    expect(restored.progress.observations).toEqual(expected);
    expect(restored.events).toContainEqual(
      expect.objectContaining({
        kind: "recover",
        samples: Object.entries(expected).map(([unitId, observed]) => ({
          unitId,
          ...observed,
        })),
      }),
    );
    await mergeBookBackup(key, archived);
    expect((await exportBookBackup(key)).events).toEqual(restored.events);
  },
);

it("keeps the existing consultation and correction, deduplicates archived evidence, and retains bookmark tombstones", async () => {
  const { book, index, first, second, left, right, snapshot } = await fixture();
  const { key } = await saveEdition(book);
  await bindDriveAccount("account-a");
  await updateProgress(key, (state) => ({
    state: setLastConsultation(
      index,
      changeMode(index, state, first.id, "unread"),
      left,
    ),
    events: [
      { kind: "mode", scopeId: first.id, mode: "unread" },
      { kind: "visit", position: left },
    ],
  }));
  const [bookmark] = await addBookmark(book.workId, {
    editionId: book.editionId,
    sectionId: first.id,
    position: left,
    title: "Jardin",
    excerpt: "Passerelle",
  });
  await removeBookmark(book.workId, bookmark!.id);
  const observation = { unitId: right.blockId, elapsedMs: 1250, coverage: 3 };
  const incoming: BookBackupSnapshot = {
    ...snapshot,
    progress: {
      observations: { [right.blockId]: { elapsedMs: 1250, coverage: 3 } },
      modes: { [first.id]: "read" },
      last: right,
    },
    events: [
      {
        deviceId: "backup-device",
        clock: 10,
        kind: "mode",
        scopeId: first.id,
        mode: "read",
      },
      { deviceId: "backup-device", clock: 11, kind: "visit", position: right },
      {
        deviceId: "backup-device",
        clock: 12,
        kind: "observe",
        samples: [observation],
      },
    ],
    bookmarks: [
      { ...bookmark!, clock: 50 },
      {
        deviceId: "backup-device",
        clock: 1,
        id: "f".repeat(64),
        deleted: false,
        editionId: book.editionId,
        position: right,
        sectionId: second.id,
        title: "Rivage",
        excerpt: "La lumière",
      },
    ],
  };
  expect(await mergeBookBackup(key, incoming)).toEqual({ changed: true });
  expect(await mergeBookBackup(key, incoming)).toEqual({ changed: false });
  expect(await readProgress(key)).toEqual({
    observations: { [right.blockId]: { elapsedMs: 1250, coverage: 3 } },
    modes: { [first.id]: "unread" },
    last: left,
  });
  expect(await readBookmarks(book.workId)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: bookmark!.id, deleted: true }),
      incoming.bookmarks?.[1],
    ]),
  );
  expect(await readRestoredProgressJournals(key)).toEqual([
    expect.objectContaining({
      journal: { deviceId: "backup-device", events: [incoming.events[2]] },
    }),
  ]);
  expect(await hasPendingDriveProgress("account-a")).toBe(true);
});

it("conservatively adds eventless evidence and falls back to the archive position", async () => {
  const data = await fixture();
  const { book, index, left, right, snapshot } = data;
  const { key } = await saveEdition(book);
  await updateProgress(key, (state) => ({
    state: observeReading(index, state, left.blockId, 1200, 1),
    events: [
      {
        kind: "observe",
        samples: [{ unitId: left.blockId, elapsedMs: 1200, coverage: 1 }],
      },
    ],
  }));
  const incoming = {
    ...snapshot,
    progress: {
      observations: { [left.blockId]: { elapsedMs: 1500, coverage: 2 } },
      modes: {},
      last: right,
    },
  };
  expect(await mergeBookBackup(key, incoming)).toEqual({ changed: true });
  expect(await mergeBookBackup(key, incoming)).toEqual({ changed: false });
  expect(await readProgress(key)).toEqual({
    observations: { [left.blockId]: { elapsedMs: 1500, coverage: 3 } },
    modes: {},
    last: right,
  });
});

it("replaces from a different archive atomically and keeps migrated and archived readings without doubling overlapping time", async () => {
  const data = await fixture();
  const { book, index, left, right } = data;
  const { key } = await saveEdition(book);
  await updateProgress(key, (state) => ({
    state: observeReading(index, state, left.blockId, 1200, 1),
    events: [
      {
        kind: "observe",
        samples: [{ unitId: left.blockId, elapsedMs: 1200, coverage: 1 }],
      },
    ],
  }));
  await locate(key, left, data);
  const revised = await fixture(`${text}\n\n# Estuaire\n\nUn paysage nouveau.`);
  const incoming = {
    ...revised.snapshot,
    progress: {
      observations: {
        [left.blockId]: { elapsedMs: 2000, coverage: 2 },
        [right.blockId]: { elapsedMs: 800, coverage: 1 },
      },
      modes: {},
      last: right,
    },
  };
  const result = await replaceWithBookBackup(key, incoming);
  expect(result).toMatchObject({ replaced: true, omitted: 0 });
  expect(result.key).not.toBe(key);
  expect(await listBooks()).toMatchObject([
    { key: result.key, hasPreviousEdition: true },
  ]);
  expect(await exportPreviousEdition(result.key)).toMatchObject({
    book: { editionId: book.editionId },
  });
  expect(await readProgress(result.key)).toEqual({
    observations: {
      [left.blockId]: { elapsedMs: 2000, coverage: 3 },
      [right.blockId]: { elapsedMs: 800, coverage: 1 },
    },
    modes: {},
    last: left,
  });
});

it("keeps a reset when adopting a revision with stale inherited readings and new reading evidence", async () => {
  const { book, index, first, left } = await fixture();
  const { key } = await saveEdition(book);
  const resetId = "1c072606-eb9e-4e50-8f05-d83787f5841d";
  await updateProgress(key, (state) => ({
    state: resetReading(index, state, first.id, resetId),
    events: [{ kind: "reset", scopeId: first.id, resetId }],
  }));
  const revised = await fixture(`${text}\n\n# Estuaire\n\nUn paysage nouveau.`);
  const replacement = {
    ...revised.book,
    workId: book.workId,
    replacesEditionId: book.editionId,
  };
  const deviceId = "revision-device";
  const { key: revisedKey } = await adoptDriveEdition(
    key,
    replacement,
    revised.index,
    [
      {
        kind: "migrate",
        deviceId,
        clock: 1,
        samples: [
          {
            unitId: left.blockId,
            elapsedMs: READING_TIME_MS,
            coverage: FULL_COVERAGE,
          },
        ],
      },
      {
        kind: "observe",
        deviceId,
        clock: 2,
        samples: [
          { unitId: left.blockId, elapsedMs: READING_TIME_MS, coverage: 1 },
        ],
      },
    ],
  );
  const snapshot = await exportBookBackup(revisedKey);
  expect(snapshot.progress.observations).toEqual({
    [left.blockId]: { elapsedMs: READING_TIME_MS, coverage: 1 },
  });
  expect(snapshot.progress.resets).toEqual({ [first.id]: resetId });
  expect(snapshot.events).toContainEqual(
    expect.objectContaining({
      kind: "reset",
      scopeId: first.id,
      resetId,
      inherited: { deviceId: expect.any(String), clock: 1 },
    }),
  );
});

it("rejects a matching declared identity when the archive has a different render", async () => {
  const { book, snapshot } = await fixture();
  const { key } = await saveEdition(book);
  const other = await fixture(`${text}\n\nUn texte différent.`);
  await expect(
    mergeBookBackup(key, {
      ...snapshot,
      book: { ...other.book, workId: book.workId, editionId: book.editionId },
    }),
  ).rejects.toBeInstanceOf(BackupDifferentEditionError);
  expect(await exportBookBackup(key)).toMatchObject({ book });
});

it("treats a canonicalized archive round-trip as the same edition", async () => {
  const { book, snapshot } = await fixture();
  const canonical = decodeEditionPackage(encodeEditionPackage(book));
  const archived = {
    ...snapshot,
    book: {
      ...canonical.manifest,
      fragments: canonical.fragments,
      resources: [],
    },
  };
  const { key } = await saveEdition(book);
  await expect(mergeBookBackup(key, archived)).resolves.toEqual({
    changed: false,
  });
  await expect(replaceWithBookBackup(key, archived)).resolves.toEqual({
    key,
    omitted: 0,
    replaced: false,
    backupMerged: false,
  });
});

it("restores an independent copy and lets its revision use the original edition’s source", async () => {
  const { book, snapshot } = await fixture();
  const original = await saveEdition(book);
  const copy = { ...book, workId: "copy-test", title: `${book.title} (copie)` };
  await restoreBookBackup({ ...snapshot, book: copy });
  const copyKey = JSON.stringify([copy.workId, copy.editionId]);
  const revised = await fixture(`${text}\n\n# Estuaire\n\nUn paysage nouveau.`);
  const revisedOriginal = await replaceEdition(original.key, revised.book);
  const revisedCopy = await replaceWithBookBackup(copyKey, revised.snapshot);
  expect(revisedOriginal.replaced).toBe(true);
  expect(revisedCopy.replaced).toBe(true);
  expect((await listBooks()).map(({ key }) => key).sort()).toEqual(
    [revisedOriginal.key, revisedCopy.key].sort(),
  );
});

it("requeues a gap filled by a second archive after the original device cursor has advanced", async () => {
  const { book, left, right, snapshot } = await fixture();
  await bindDriveAccount("account-a");
  const { key } = await saveEdition(book);
  const partial = (unitId: string, clock: number): BookBackupSnapshot => ({
    ...snapshot,
    progress: {
      observations: { [unitId]: { elapsedMs: 100, coverage: 1 } },
      modes: {},
    },
    events: [
      {
        kind: "observe",
        deviceId: "backup-device",
        clock,
        samples: [{ unitId, elapsedMs: 100, coverage: 1 }],
      },
    ],
  });
  await mergeBookBackup(key, partial(right.blockId, 20));
  const [first] = await readRestoredProgressJournals(key);
  await writeDriveProgressCursor("account-a", first!.cursorKey, {
    sentThrough: 0,
    pendingThrough: 20,
  });
  await writeDriveProgressCursor("account-a", first!.cursorKey, {
    sentThrough: 20,
  });
  expect(await hasPendingDriveProgress("account-a")).toBe(false);
  await mergeBookBackup(key, partial(left.blockId, 8));
  const [second] = await readRestoredProgressJournals(key);
  expect(second!.cursorKey).not.toBe(first!.cursorKey);
  expect(second!.journal.events.map(({ clock }) => clock)).toEqual([8, 20]);
  expect(await hasPendingDriveProgress("account-a")).toBe(true);
});

it("rolls back a replacement if the merged bookmark payload cannot be persisted", async () => {
  const { book } = await fixture();
  const { key } = await saveEdition(book);
  const revised = await fixture(`${text}\n\n# Estuaire\n\nUn paysage nouveau.`);
  await expect(
    replaceWithBookBackup(key, {
      ...revised.snapshot,
      book: { ...revised.book, workId: book.workId },
      bookmarks: [
        { id: "malformed", deviceId: "archive", clock: 1, deleted: true },
      ],
    }),
  ).rejects.toThrow();
  expect(await listBooks()).toMatchObject([{ key }]);
  expect(await exportPreviousEdition(key)).toBeUndefined();
  await expect(exportBookBackup(key)).resolves.toMatchObject({ book });
});

it.each(["restore", "merge", "replace"] as const)(
  "rejects an archive clock that leaves no room for further synchronized edits during %s",
  async (operation) => {
    const data = await fixture();
    const { key } = await saveEdition(data.book);
    const source =
      operation === "merge"
        ? data
        : await fixture(`${text}\n\n# Estuaire\n\nUn paysage nouveau.`);
    const event = {
      kind: "visit" as const,
      deviceId: "backup-device",
      clock: 2 ** 48,
      position: source.right,
    };
    const archive = {
      ...source.snapshot,
      progress: { ...source.snapshot.progress, last: source.right },
      events: [event],
    };
    const actions = {
      restore: () => restoreBookBackup(archive),
      merge: () => mergeBookBackup(key, archive),
      replace: () => replaceWithBookBackup(key, archive),
    };

    await expect(actions[operation]()).rejects.toThrow(
      /horloge.+hors limites/iu,
    );
    expect(await listBooks()).toMatchObject([{ key }]);
    expect(await exportPreviousEdition(key)).toBeUndefined();
    expect((await exportBookBackup(key)).events).toEqual([]);
  },
);

it("keeps remapped bookmarks ahead of their old Drive record without incrementing on repeated import", async () => {
  const { book } = await fixture();
  const { key } = await saveEdition(book);
  const revised = await fixture(`${text}\n\n# Estuaire\n\nUn paysage nouveau.`);
  const archived = {
    ...revised.book,
    workId: book.workId,
    editionId: "f".repeat(64),
  };
  const previous = {
    id: "f".repeat(64),
    deviceId: "archive",
    clock: 10,
    deleted: false as const,
    editionId: archived.editionId,
    sectionId: revised.second.id,
    position: revised.right,
    title: "Rivage",
    excerpt: "Le fleuve",
  };
  const backup = { ...revised.snapshot, book: archived, bookmarks: [previous] };
  const replacement = await replaceWithBookBackup(key, backup);
  const [, nextEdition] = JSON.parse(replacement.key) as [string, string];
  const remapped = (await readBookmarks(book.workId))[0]!;
  expect(remapped).toMatchObject({ editionId: nextEdition, clock: 11 });
  expect(await mergeRemoteBookmarks(book.workId, [previous])).toEqual([
    remapped,
  ]);
  const before = await readBookmarkSyncState(book.workId);
  expect(await replaceWithBookBackup(replacement.key, backup)).toMatchObject({
    replaced: false,
    backupMerged: false,
  });
  expect(await readBookmarkSyncState(book.workId)).toEqual(before);
});

it.each([true, false])(
  "honors an archived bookmark removal only for the target work's own history (%s)",
  async (sameWork) => {
    const data = await fixture();
    const { book, left, first } = data;
    const { key } = await saveEdition(book);
    const [bookmark] = await addBookmark(book.workId, {
      editionId: book.editionId,
      sectionId: first.id,
      position: left,
      title: "Jardin",
      excerpt: "Une passerelle",
    });
    const revised = await fixture(
      `${text}\n\n# Estuaire\n\nUn paysage nouveau.`,
    );
    const backup = {
      ...revised.snapshot,
      book: {
        ...revised.book,
        workId: sameWork ? book.workId : "copy-other-work",
      },
      bookmarks: [
        {
          id: bookmark!.id,
          clock: bookmark!.clock + 1,
          deviceId: "archive",
          deleted: true as const,
        },
      ],
    };
    await replaceWithBookBackup(key, backup);
    expect(await readBookmarks(book.workId)).toMatchObject([
      { id: bookmark!.id, deleted: sameWork },
    ]);
  },
);
