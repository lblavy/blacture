import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import {
  BOOK_SCOPE,
  FULL_COVERAGE,
  READING_TIME_MS,
} from "../src/domain/progress";
import { mergeProgressEvents } from "../src/domain/progress-sync";
import { createProgressSession } from "../src/reader/progress-session";
import * as observer from "../src/reader/reading-observer";
import * as storage from "../src/storage";
import type { ImportedBook } from "../src/import";

function controls() {
  return {
    contents: document.createElement("article"),
    toolbar: document.createElement("header"),
    error: document.createElement("output"),
  };
}

async function edition(title: string) {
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
        html: '<p data-block-id="a1">Premier chemin.</p>',
        blockIds: ["a1"],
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

it("writes the book modes from the library with the stored summary and Drive journal", async () => {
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
    const observations = (await storage.readProgress(entry.key)).observations;
    const consultationBefore = (await storage.listBooks()).find(
      ({ key }) => key === entry.key,
    )?.localConsultationOrder;
    await session.setBookMode(entry, "read");
    expect(
      (await storage.listBooks()).find(({ key }) => key === entry.key),
    ).toMatchObject({
      localConsultationOrder: consultationBefore,
      progress: { status: "complete", percent: 100, hasLast: true },
    });
    await session.setBookMode(entry, "unread");
    await session.setBookMode(entry, "auto");
    expect(await storage.readProgress(entry.key)).toMatchObject({
      observations,
      modes: { [BOOK_SCOPE]: "auto" },
      last: { fragmentId: "a", blockId: "a1" },
    });
    expect((await notify.mock.results.at(-1)?.value)?.slice(-3)).toMatchObject(
      ["read", "unread", "auto"].map((mode) => ({
        kind: "mode",
        scopeId: BOOK_SCOPE,
        mode,
      })),
    );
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
      kind: "mode",
      scopeId: "first",
      mode: "read",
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

it("keeps branch corrections as commands and skips redundant choices", async () => {
  const { entry, manifest } = await edition("Journal des corrections");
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
    session.setMode(BOOK_SCOPE, "read");
    await session.settled();
    session.setMode("first", "unread");
    await session.settled();
    session.setMode(BOOK_SCOPE, "read");
    await session.settled();
    session.setMode(BOOK_SCOPE, "read");
    await session.settled();
    expect(await progressEvents(entry.key)).toMatchObject([
      { kind: "visit", position: { fragmentId: "a" } },
      { kind: "mode", scopeId: "@book", mode: "read" },
      { kind: "mode", scopeId: "first", mode: "unread" },
      { kind: "mode", scopeId: "@book", mode: "read" },
    ]);
    expect((await storage.readProgress(entry.key)).modes).toEqual({
      "@book": "read",
    });
  } finally {
    session.dispose();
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

it("keeps forced choices and exact resume positions distinct in persisted state", async () => {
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
      { [BOOK_SCOPE]: "read" },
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
      { [BOOK_SCOPE]: "read", first: "unread" },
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
