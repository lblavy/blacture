import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import {
  BOOK_SCOPE,
  FULL_COVERAGE,
  READING_TIME_MS,
  resetReading,
  summarizeProgress,
} from "../src/domain/progress";
import { mergeProgressEvents } from "../src/domain/progress-sync";
import { createProgressSession } from "../src/reader/progress-session";
import * as observer from "../src/reader/reading-observer";
import * as storage from "../src/storage";
import { readProgressEvent } from "../src/sync/progress-batches";
import type { ImportedBook } from "../src/import";

function controls() {
  return {
    contents: document.createElement("article"),
    toolbar: document.createElement("header"),
    error: document.createElement("output"),
  };
}

async function edition(title: string, firstBlocks: readonly string[] = ["a1"]) {
  const book: ImportedBook = {
    schemaVersion: 1,
    workId: title,
    editionId: "reading",
    title,
    sections: [
      {
        id: "first",
        parentId: null,
        title: "Lecture initiale",
        level: 1,
        fragmentIds: ["a"],
      },
      {
        id: "second",
        parentId: null,
        title: "Lecture suivante",
        level: 1,
        fragmentIds: ["b"],
      },
    ],
    fragments: [
      {
        id: "a",
        sectionId: "first",
        html: firstBlocks
          .map((id) => `<p data-block-id="${id}">Premier chemin.</p>`)
          .join(""),
        blockIds: [...firstBlocks],
        resourceIds: [],
      },
      {
        id: "b",
        sectionId: "second",
        html: '<p data-block-id="b1">Deuxième chemin.</p>',
        blockIds: ["b1"],
        resourceIds: [],
      },
    ],
    resources: [],
    destinations: {},
    diagnostics: [],
  };
  const entry = await storage.saveEdition(book);
  const manifest = (await storage.readManifest(entry.key))!;
  return { entry, manifest };
}

async function progressEvents(key: string) {
  const journal = await storage.readProgressJournal(key);
  return journal?.events;
}

it("marks and resets a book from the library while retaining the last consultation", async () => {
  const { entry, manifest } = await edition("Suivi depuis le catalogue");
  const view = controls();
  const notify = vi.fn(() => progressEvents(entry.key));
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const publish = vi.fn();
  const session = createProgressSession(view, publish, notify);
  try {
    session.show({ key: entry.key, manifest, position: { fragmentId: "a" } });
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    watch.mock.calls[0]![3]({ id: "a1", elapsedMs: 500, coverage: 15 });
    session.close();
    await session.settled();
    const consultationBefore = (await storage.listBooks()).find(
      ({ key }) => key === entry.key,
    )?.localConsultationOrder;
    await session.setBookMode(entry, "read");
    expect(
      (await storage.listBooks()).find(({ key }) => key === entry.key),
    ).toMatchObject({
      localConsultationOrder: consultationBefore,
      progress: {
        status: "complete",
        percent: 100,
        hasLast: true,
        remainingWeight: 0,
      },
    });
    await session.setBookMode(entry, "unread");
    expect(await storage.readProgress(entry.key)).toMatchObject({
      observations: {},
      last: { fragmentId: "a", blockId: "a1" },
    });
    expect(await storage.readProgress(entry.key)).toHaveProperty("resets", {
      [BOOK_SCOPE]: expect.any(String),
    });
    const reset = await storage.readProgress(entry.key);
    const index = await storage.readReadingIndex(entry.key, manifest);
    expect(
      (await storage.listBooks()).find(({ key }) => key === entry.key)?.progress
        ?.remainingWeight,
    ).toBe(summarizeProgress(index, reset).book.totalWeight);
    expect((await notify.mock.results.at(-1)?.value)?.slice(-2)).toMatchObject([
      { kind: "observe" },
      { kind: "reset", scopeId: BOOK_SCOPE, resetId: expect.any(String) },
    ]);
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("keeps the catalog estimate current even when the displayed percentage is unchanged", async () => {
  const ids = Array.from({ length: 300 }, (_, index) => `paragraph-${index}`);
  const { entry, manifest } = await edition("Estimation du catalogue", ids);
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const session = createProgressSession(controls(), vi.fn());
  async function catalogProgress() {
    return (await storage.listBooks()).find(({ key }) => key === entry.key)
      ?.progress;
  }
  try {
    session.show({ key: entry.key, manifest, position: { fragmentId: "a" } });
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    const observe = watch.mock.calls[0]![6]!;
    observe(ids.slice(0, 4).map((id) => ({ id, coverage: FULL_COVERAGE })));
    await session.settled();
    const before = await catalogProgress();
    expect(before).toMatchObject({ status: "partial", percent: 1 });

    observe([{ id: ids[4]!, coverage: FULL_COVERAGE }]);
    await session.settled();
    const after = await catalogProgress();
    expect(after?.percent).toBe(before?.percent);
    const index = await storage.readReadingIndex(entry.key, manifest);
    const expected = summarizeProgress(
      index,
      await storage.readProgress(entry.key),
    ).book.remainingWeight;
    expect(after?.remainingWeight).toBe(expected);
    expect(after?.remainingWeight).toBeLessThan(before!.remainingWeight!);
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("notifie les changements à synchroniser après l’enregistrement effectif du journal", async () => {
  const { entry, manifest } = await edition("Notifications de progression");
  const view = controls();
  const notify = vi.fn(() => progressEvents(entry.key));
  const publish = vi.fn();
  const session = createProgressSession(view, publish, notify);
  try {
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "a" },
    });
    await vi.waitFor(() => expect(publish).toHaveBeenCalled());
    await session.settled();
    expect(notify).toHaveBeenCalledOnce();
    session.setMode("first", "read");
    await session.settled();
    expect(notify).toHaveBeenCalledTimes(2);
    expect((await notify.mock.results[1]!.value)?.at(-1)).toMatchObject({
      kind: "observe",
      samples: [{ unitId: "a1", coverage: FULL_COVERAGE }],
    });
    session.setMode("first", "read");
    await session.settled();
    expect(notify).toHaveBeenCalledTimes(2);
  } finally {
    session.dispose();
  }
});

it("puts a reopened book first locally even when reopening the same passage", async () => {
  const first = await edition("Les dunes du matin");
  const second = await edition("Mer calme");
  const notify = vi.fn();
  const session = createProgressSession(controls(), vi.fn(), notify);
  async function consult({ entry, manifest }: typeof first) {
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "a" },
    });
    session.close();
    await session.settled();
  }

  try {
    await consult(first);
    await consult(second);
    await consult(first);
    const byKey = new Map(
      (await storage.listBooks()).map((book) => [book.key, book]),
    );
    expect(byKey.get(first.entry.key)?.localConsultationOrder).toBeGreaterThan(
      byKey.get(second.entry.key)?.localConsultationOrder ?? 0,
    );
    expect(await progressEvents(first.entry.key)).toMatchObject([
      { kind: "visit", position: { fragmentId: "a" } },
    ]);
    expect(notify).toHaveBeenCalledTimes(3);
  } finally {
    session.dispose();
  }
});

it("records the last consultation in the visible neighboring fragment", async () => {
  const { entry, manifest } = await edition("Lecture publiée par fenêtre");
  const view = controls();
  view.contents.innerHTML =
    '<div data-reader-fragment="a"></div><div data-reader-fragment="b"></div>';
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const publish = vi.fn();
  const session = createProgressSession(view, publish);
  try {
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "a" },
    });
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    const sample = watch.mock.calls[0]![3];
    const visibleNeighbor = {
      id: "b1",
      fragmentId: "b",
      elapsedMs: 900,
      coverage: 15,
    };
    sample(visibleNeighbor);
    await session.settled();
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "b" },
      fromScroll: true,
    });
    await session.settled();
    expect(await storage.readProgress(entry.key)).toMatchObject({
      last: { fragmentId: "b", blockId: "b1" },
      observations: { b1: { elapsedMs: 900, coverage: 15 } },
    });
    expect(await progressEvents(entry.key)).toMatchObject([
      { kind: "visit", position: { fragmentId: "a" } },
      { kind: "visit", position: { fragmentId: "b", blockId: "b1" } },
      {
        kind: "observe",
        samples: [{ unitId: "b1", elapsedMs: 900, coverage: 15 }],
      },
    ]);
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("keeps traversal across adjacent passages and writes each acquired band once without moving the latest consultation", async () => {
  const { entry, manifest } = await edition("Parcours du tableau des auteurs");
  const view = controls();
  view.contents.innerHTML =
    '<div data-reader-fragment="a"></div><div data-reader-fragment="b"></div>';
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const session = createProgressSession(view, vi.fn());
  try {
    session.show({ key: entry.key, manifest, position: { fragmentId: "a" } });
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    const traverse = watch.mock.calls[0]![6]!;
    expect(traverse).toBeTypeOf("function");
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "b" },
      fromScroll: true,
    });
    expect(watch).toHaveBeenCalledOnce();
    const samples = [
      { id: "a1", fragmentId: "a", coverage: 0b0011 },
      { id: "b1", fragmentId: "b", coverage: FULL_COVERAGE },
    ];
    traverse(samples);
    traverse(samples);
    await session.settled();
    traverse(samples);
    await session.settled();
    expect(await storage.readProgress(entry.key)).toMatchObject({
      last: { fragmentId: "b" },
      observations: {
        a1: { elapsedMs: READING_TIME_MS, coverage: 0b0011 },
        b1: { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
      },
    });
    expect(await progressEvents(entry.key)).toMatchObject([
      { kind: "visit", position: { fragmentId: "a" } },
      { kind: "visit", position: { fragmentId: "b" } },
      {
        kind: "observe",
        samples: [
          { unitId: "a1", elapsedMs: READING_TIME_MS, coverage: 0b0011 },
          { unitId: "b1", elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
        ],
      },
    ]);
    await expect(
      session.bookmarkReading(entry.key, manifest),
    ).resolves.toMatchObject({
      complete: false,
      firstUnread: { fragmentId: "a", blockId: "a1" },
    });
    const journal = await storage.readProgressJournal(entry.key);
    const index = await storage.readReadingIndex(entry.key, manifest);
    expect(mergeProgressEvents(index, journal!.events)).toEqual(
      await storage.readProgress(entry.key),
    );
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("keeps a large traversal in one write using journal events accepted by Drive", async () => {
  const ids = Array.from({ length: 131 }, (_, index) => `paragraph-${index}`);
  const { entry, manifest } = await edition(
    "Parcours d’une longue notice",
    ids,
  );
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const update = vi.spyOn(storage, "updateProgress");
  const session = createProgressSession(controls(), vi.fn());
  try {
    session.show({ key: entry.key, manifest, position: { fragmentId: "a" } });
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    await session.settled();
    update.mockClear();
    const traverse = watch.mock.calls[0]![6]!;
    const samples = ids.map((id) => ({ id, coverage: FULL_COVERAGE }));
    traverse([
      ...samples,
      { id: "paragraph-0", coverage: 0b0011 },
      { id: "b1", coverage: 0 },
    ]);
    traverse(samples);
    await session.settled();
    expect(update).toHaveBeenCalledTimes(1);
    const journal = (await progressEvents(entry.key))!.map((event) =>
      readProgressEvent(event),
    );
    const observations = journal.flatMap((event) =>
      event.kind === "observe" ? [event.samples] : [],
    );
    expect(observations.map((samples) => samples.length)).toEqual([128, 3]);
    expect(observations.flat().map(({ unitId }) => unitId)).toEqual(ids);
  } finally {
    session.dispose();
    update.mockRestore();
    watch.mockRestore();
  }
});

it("accepts the same traversal again after a temporary storage failure", async () => {
  const { entry, manifest } = await edition(
    "Reprise après écriture indisponible",
  );
  const view = controls();
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const update = vi.spyOn(storage, "updateProgress");
  const session = createProgressSession(view, vi.fn());
  try {
    session.show({ key: entry.key, manifest, position: { fragmentId: "a" } });
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    await session.settled();
    const traverse = watch.mock.calls[0]![6]!;
    const samples = [{ id: "a1", coverage: 0b0011 }];
    update.mockRejectedValueOnce(new Error("Stockage indisponible"));

    traverse(samples);
    await session.settled();
    expect(session.failedWrites).toBe(1);
    expect((await storage.readProgress(entry.key)).observations).toEqual({});

    traverse(samples);
    await session.settled();
    expect((await storage.readProgress(entry.key)).observations).toEqual({
      a1: { elapsedMs: READING_TIME_MS, coverage: 0b0011 },
    });
    expect(view.error.textContent).toBe("");
  } finally {
    session.dispose();
    update.mockRestore();
    watch.mockRestore();
  }
});

it("updates a legacy rounded catalog percentage from the existing progress when opening the book", async () => {
  const ids = Array.from({ length: 110 }, (_, index) => `paragraph-${index}`);
  const { entry, manifest } = await edition("Grande anthologie", ids);
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const session = createProgressSession(controls(), vi.fn());
  const passage = { key: entry.key, manifest, position: { fragmentId: "a" } };
  try {
    session.show(passage);
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    watch.mock.calls[0]![6]!([{ id: ids[0]!, coverage: FULL_COVERAGE }]);
    await session.settled();
    await storage.updateProgress(entry.key, (state) => ({
      state,
      summary: { status: "partial", percent: 1, hasLast: true },
    }));

    session.show(passage);
    await session.settled();
    const stored = await storage.listBooks();
    const percent = stored.find(({ key }) => key === entry.key)?.progress
      ?.percent;
    expect(percent).toBeGreaterThan(0);
    expect(percent).toBeLessThan(1);
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("emits visits and observation deltas only when their stored values change", async () => {
  const { entry, manifest } = await edition("Journal des observations");
  const view = controls();
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const publish = vi.fn();
  const session = createProgressSession(view, publish);
  try {
    const passage = {
      key: entry.key,
      manifest,
      position: { fragmentId: "a" },
    };
    session.show(passage);
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    await session.settled();
    expect(await progressEvents(entry.key)).toMatchObject([
      { kind: "visit", position: { fragmentId: "a" } },
    ]);

    // Navigate in another session before the existing observer queues its
    // next sample. The write must compare with the current stored position.
    const otherSession = createProgressSession(controls(), vi.fn());
    try {
      otherSession.show({
        ...passage,
        position: { fragmentId: "b" },
      });
      await otherSession.settled();
    } finally {
      otherSession.dispose();
    }
    const sample = watch.mock.calls[0]![3];
    sample({ id: "a1", elapsedMs: 0, coverage: 1 });
    sample({ id: "a1", elapsedMs: 650, coverage: 1 });
    sample({ id: "a1", elapsedMs: 875, coverage: 2 });
    await session.settled();

    expect(await progressEvents(entry.key)).toMatchObject([
      { kind: "visit", position: { fragmentId: "a" } },
      { kind: "visit", position: { fragmentId: "b" } },
      { kind: "visit", position: { fragmentId: "a", blockId: "a1" } },
      {
        kind: "observe",
        samples: [{ unitId: "a1", elapsedMs: 650, coverage: 1 }],
      },
      {
        kind: "observe",
        samples: [{ unitId: "a1", elapsedMs: 875, coverage: 2 }],
      },
    ]);
    expect((await storage.readProgress(entry.key)).observations.a1).toEqual({
      elapsedMs: 1_525,
      coverage: 3,
    });
    sample({ id: "a1", elapsedMs: 500, coverage: 0 });
    sample({ id: "a1", elapsedMs: READING_TIME_MS + 100, coverage: 31 });
    sample({ id: "a1", elapsedMs: 500, coverage: FULL_COVERAGE });
    await session.settled();
    expect((await progressEvents(entry.key))?.slice(5)).toMatchObject([
      {
        kind: "observe",
        samples: [
          {
            unitId: "a1",
            elapsedMs: READING_TIME_MS,
            coverage: FULL_COVERAGE,
          },
        ],
      },
    ]);
    const journal = await storage.readProgressJournal(entry.key);
    const index = await storage.readReadingIndex(entry.key, manifest);
    expect(mergeProgressEvents(index, journal!.events)).toEqual(
      await storage.readProgress(entry.key),
    );
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("starts reading again after resetting a section and retains other sections", async () => {
  const { entry, manifest } = await edition("Journal des corrections");
  const view = controls();
  const watch = vi.spyOn(observer, "watchReading").mockReturnValue(() => {});
  const publish = vi.fn();
  const session = createProgressSession(view, publish);
  try {
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "a" },
    });
    await vi.waitFor(() => expect(publish).toHaveBeenCalled());
    await session.settled();
    session.setMode(BOOK_SCOPE, "read");
    await session.settled();
    session.setMode("first", "unread");
    await session.settled();
    const resetState = await storage.readProgress(entry.key);
    expect(resetState.observations).toEqual({
      b1: { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    });
    const resetId = resetState.resets?.first;
    const latestWatch = watch.mock.calls.at(-1)!;
    latestWatch[3]({ id: "a1", elapsedMs: 650, coverage: 1 });
    latestWatch[6]?.([{ id: "a1", coverage: 3 }]);
    await session.settled();
    expect((await storage.readProgress(entry.key)).observations.a1).toEqual({
      elapsedMs: READING_TIME_MS,
      coverage: 3,
    });
    expect((await progressEvents(entry.key))?.slice(-2)).toMatchObject([
      { kind: "observe", samples: [{ unitId: "a1", afterReset: resetId }] },
      { kind: "observe", samples: [{ unitId: "a1", afterReset: resetId }] },
    ]);
    session.setMode(BOOK_SCOPE, "read");
    await session.settled();
    session.setMode(BOOK_SCOPE, "read");
    await session.settled();
    const index = await storage.readReadingIndex(entry.key, manifest);
    const events = (await progressEvents(entry.key))!;
    expect(events.filter(({ kind }) => kind === "observe")).toHaveLength(4);
    expect(mergeProgressEvents(index, events)).toEqual(
      await storage.readProgress(entry.key),
    );
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("keeps the latest block when resuming after a cancelled application update", async () => {
  const { entry, manifest } = await edition("Reprise après mise à jour");
  const view = controls();
  const publish = vi.fn();
  const session = createProgressSession(view, publish);
  try {
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "a" },
    });
    await vi.waitFor(() => expect(publish).toHaveBeenCalled());
    await session.settled();
    const last = { fragmentId: "a", blockId: "a1" };
    await storage.updateProgress(entry.key, (state) => ({
      state: { ...state, last },
    }));
    const resume = session.suspend();
    resume();
    await session.settled();
    expect(await storage.readProgress(entry.key)).toMatchObject({ last });
  } finally {
    session.dispose();
  }
});

it("keeps completion, reset and exact resume position distinct in persisted state", async () => {
  const { entry, manifest } = await edition("Test reprise");
  const view = controls();
  const publish = vi.fn();
  const session = createProgressSession(view, publish);
  try {
    await expect(session.lastPosition(entry.key)).resolves.toBeUndefined();
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "a" },
    });
    await vi.waitFor(() =>
      expect(publish).toHaveBeenLastCalledWith(
        expect.objectContaining({
          book: expect.objectContaining({ status: "unstarted" }),
        }),
        {},
      ),
    );
    await session.settled();
    session.setMode(BOOK_SCOPE, "read");
    await session.settled();
    expect(publish).toHaveBeenLastCalledWith(
      expect.objectContaining({
        book: expect.objectContaining({ status: "complete" }),
      }),
      {},
    );
    const completed = await session.bookmarkReading(entry.key, manifest);
    expect(completed.complete).toBe(true);
    expect(completed.firstUnread).toBeUndefined();
    session.setMode("first", "unread");
    await session.settled();
    expect(publish).toHaveBeenLastCalledWith(
      expect.objectContaining({
        book: expect.objectContaining({ status: "partial" }),
      }),
      { first: "auto" },
    );
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "b", blockId: "b1" },
    });
    await session.settled();
    await expect(session.lastPosition(entry.key)).resolves.toEqual({
      fragmentId: "b",
      blockId: "b1",
    });
    await expect(
      session.bookmarkReading(entry.key, manifest),
    ).resolves.toMatchObject({
      complete: false,
      firstUnread: { fragmentId: "a", blockId: "a1" },
    });
    expect(
      (await storage.listBooks()).find(({ key }) => key === entry.key)
        ?.progress,
    ).toMatchObject({
      status: "partial",
      hasLast: true,
    });
  } finally {
    session.dispose();
  }
});

it("refreshes a synchronized reset and drops samples from before the refresh", async () => {
  const { entry, manifest } = await edition("Remise à zéro reçue");
  const index = await storage.readReadingIndex(entry.key, manifest);
  const publish = vi.fn();
  const watch = vi
    .spyOn(observer, "watchReading")
    .mockImplementationOnce(
      (
        _contents,
        _toolbar,
        _units,
        _onSample,
        _mountedUnits,
        _header,
        traverse,
      ) =>
        () => {
          traverse?.([{ id: "a1", coverage: FULL_COVERAGE }]);
        },
    )
    .mockReturnValue(() => {});
  const session = createProgressSession(controls(), publish);
  const resetId = crypto.randomUUID();
  try {
    session.show({ key: entry.key, manifest, position: { fragmentId: "a" } });
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    await session.settled();
    await storage.updateProgress(entry.key, (previous) => ({
      state: resetReading(index, previous, "first", resetId),
      events: [{ kind: "reset", scopeId: "first", resetId }],
    }));
    await session.refresh();
    await session.settled();
    expect(await storage.readProgress(entry.key)).toMatchObject({
      observations: {},
      resets: { first: resetId },
    });
    expect(publish.mock.lastCall?.[0].sections.first.percent).toBe(0);
    expect(watch).toHaveBeenCalledTimes(2);
    watch.mock.calls[1]![6]?.([{ id: "a1", coverage: 1 }]);
    await session.settled();
    expect(publish.mock.lastCall?.[0].sections.first.percent).toBeGreaterThan(
      0,
    );
    expect((await progressEvents(entry.key))?.at(-1)).toMatchObject({
      kind: "observe",
      samples: [{ unitId: "a1", afterReset: resetId }],
    });
  } finally {
    session.dispose();
    watch.mockRestore();
  }
});

it("preserves the last consultation if the reader is closed before preparation completes", async () => {
  const { entry, manifest } = await edition("Test index interrompu");
  const view = controls();
  const indexRead = vi
    .spyOn(storage, "readReadingIndex")
    .mockImplementationOnce(
      (_key, _manifest, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
        }),
    );
  const publish = vi.fn();
  const session = createProgressSession(view, publish);
  try {
    session.show({
      key: entry.key,
      manifest,
      position: { fragmentId: "a", blockId: "a1" },
    });
    session.close();
    await session.settled();
    expect(publish).not.toHaveBeenCalled();
    expect(indexRead.mock.calls[0]?.[2]?.aborted).toBe(true);
    await expect(session.lastPosition(entry.key)).resolves.toEqual({
      fragmentId: "a",
      blockId: "a1",
    });
    expect(
      (await storage.listBooks()).find(({ key }) => key === entry.key)?.progress
        ?.hasLast,
    ).toBe(true);
    expect(await progressEvents(entry.key)).toMatchObject([
      { kind: "visit", position: { fragmentId: "a", blockId: "a1" } },
    ]);
  } finally {
    session.dispose();
    indexRead.mockRestore();
  }
});
