// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  BOOK_SCOPE,
  FULL_COVERAGE,
  READING_TIME_MS,
  summarizeProgress,
  type ReadingIndex,
} from "../src/domain/progress";
import type { ProgressEvent } from "../src/domain/progress-sync";
import {
  fingerprintProgressIndex,
  nextProgressBatch,
  projectProgressBatches,
} from "../src/sync/progress-batches";

const editionKey = JSON.stringify(["work-fixture", "edition-fixture"]);
const otherEditionKey = JSON.stringify(["work-fixture", "other-edition"]);
const windows = "83a4e0a2-4bf4-4a01-847d-e8ce417e8601";
const android = "83a4e0a2-4bf4-4a01-847d-e8ce417e8602";
const index: ReadingIndex = {
  sections: [
    { id: "chapter-30", parentId: null, fragmentIds: ["fragment-30"] },
    { id: "chapter-31", parentId: null, fragmentIds: ["fragment-31"] },
    { id: "chapter-35", parentId: null, fragmentIds: ["fragment-35"] },
  ],
  fragments: {
    "fragment-30": [{ id: "passage-30", weight: 100 }],
    "fragment-31": [{ id: "passage-31", weight: 100 }],
    "fragment-35": [{ id: "passage-35", weight: 100 }],
  },
};
const indexFingerprint = await fingerprintProgressIndex(index);

function encodeBatch(
  deviceId: string,
  events: readonly ProgressEvent[],
  key = editionKey,
  spaces = 0,
) {
  return JSON.stringify(
    { schemaVersion: 1, editionKey: key, indexFingerprint, deviceId, events },
    null,
    spaces,
  );
}

function reading(
  deviceId: string,
  clock: number,
  unitId: string,
  elapsedMs = READING_TIME_MS,
  coverage = FULL_COVERAGE,
): ProgressEvent {
  return {
    kind: "observe",
    deviceId,
    clock,
    samples: [{ unitId, elapsedMs, coverage }],
  };
}

describe("échange de lots de progression entre deux appareils simulés", () => {
  it("réunit les portions d’un même bloc parcourues hors ligne et conserve la reprise après un saut", async () => {
    const windowsBatch = encodeBatch(windows, [
      reading(windows, 1, "passage-30", READING_TIME_MS, 0b0011),
    ]);
    const androidBatch = encodeBatch(android, [
      reading(android, 1, "passage-30", READING_TIME_MS, 0b1100),
      {
        kind: "visit",
        deviceId: android,
        clock: 2,
        position: { fragmentId: "fragment-35", blockId: "passage-35" },
      },
    ]);
    for (const batch of [windowsBatch, androidBatch]) {
      const local = await projectProgressBatches(index, editionKey, [batch]);
      expect(
        summarizeProgress(index, local).sections["chapter-30"],
      ).toMatchObject({
        status: "partial",
        percent: 50,
      });
    }
    const merged = await projectProgressBatches(index, editionKey, [
      androidBatch,
      windowsBatch,
      windowsBatch,
    ]);
    expect(merged).toEqual(
      await projectProgressBatches(index, editionKey, [
        windowsBatch,
        androidBatch,
      ]),
    );
    expect(merged.last?.fragmentId).toBe("fragment-35");
    const summary = summarizeProgress(index, merged);
    expect(summary.sections["chapter-30"]?.percent).toBe(100);
    expect(summary.firstUnread?.fragmentId).toBe("fragment-31");
  });

  it("retrouve les chapitres 30 et 35 après livraison désordonnée et rejouement", async () => {
    const windowsIndex = structuredClone(index);
    const androidIndex = structuredClone(index);
    const windowsReads = [
      reading(windows, 1, "passage-30"),
      reading(windows, 2, "passage-31", 1_250),
      {
        kind: "visit",
        deviceId: windows,
        clock: 3,
        position: { fragmentId: "fragment-30", blockId: "passage-30" },
      },
    ] satisfies ProgressEvent[];
    const androidReads = [
      reading(android, 1, "passage-35"),
      reading(android, 2, "passage-31", 1_750),
    ];
    const windowsBatch = encodeBatch(windows, windowsReads);
    const androidBatch = encodeBatch(android, androidReads);

    const windowsOffline = summarizeProgress(
      windowsIndex,
      await projectProgressBatches(windowsIndex, editionKey, [windowsBatch]),
    );
    const androidOffline = summarizeProgress(
      androidIndex,
      await projectProgressBatches(androidIndex, editionKey, [androidBatch]),
    );
    expect(windowsOffline.sections["chapter-30"]?.status).toBe("complete");
    expect(windowsOffline.sections["chapter-35"]?.status).toBe("unstarted");
    expect(androidOffline.sections["chapter-30"]?.status).toBe("unstarted");
    expect(androidOffline.sections["chapter-35"]?.status).toBe("complete");

    const windowsOnline = await projectProgressBatches(
      windowsIndex,
      editionKey,
      [
        androidBatch,
        windowsBatch,
        encodeBatch(android, androidReads, editionKey, 2),
      ],
    );
    const androidOnline = await projectProgressBatches(
      androidIndex,
      editionKey,
      [windowsBatch, androidBatch, windowsBatch],
    );
    expect(androidOnline).toEqual(windowsOnline);
    expect(windowsOnline.observations["passage-31"]).toEqual({
      elapsedMs: 3_000,
      coverage: FULL_COVERAGE,
    });
    expect(windowsOnline.last).toEqual({
      fragmentId: "fragment-30",
      blockId: "passage-30",
    });

    const summary = summarizeProgress(windowsIndex, windowsOnline);
    expect(summary.sections["chapter-30"]?.status).toBe("complete");
    expect(summary.sections["chapter-35"]?.status).toBe("complete");
    expect(summary.firstUnread).toEqual({
      fragmentId: "fragment-31",
      blockId: "passage-31",
    });
  });

  it("conserve les observations et la correction d’un autre appareil", async () => {
    const markedUnread = encodeBatch(windows, [
      reading(windows, 1, "passage-30"),
      {
        kind: "mode",
        deviceId: windows,
        clock: 2,
        scopeId: BOOK_SCOPE,
        mode: "unread",
      },
    ]);
    const corrected = encodeBatch(android, [
      {
        kind: "mode",
        deviceId: android,
        clock: 3,
        scopeId: "chapter-30",
        mode: "auto",
      },
    ]);
    const state = await projectProgressBatches(index, editionKey, [
      corrected,
      markedUnread,
      corrected,
    ]);
    expect(summarizeProgress(index, state).sections["chapter-30"]?.status).toBe(
      "complete",
    );
    expect(state.modes).toEqual({
      [BOOK_SCOPE]: "unread",
      "chapter-30": "auto",
    });
    expect(state.observations["passage-30"]?.elapsedMs).toBe(READING_TIME_MS);
  });

  it("converge après une remise à zéro, un ancien lot hors ligne et une nouvelle lecture", async () => {
    const windowsIndex: ReadingIndex = {
      ...index,
      sections: [
        { id: "part", parentId: null, fragmentIds: [] },
        ...index.sections.map((section) => ({
          ...section,
          parentId: section.id === "chapter-35" ? null : "part",
        })),
      ],
    };
    const androidIndex = structuredClone(windowsIndex);
    const fingerprint = await fingerprintProgressIndex(windowsIndex);
    const position = { fragmentId: "fragment-35", blockId: "passage-35" };
    const resetId = "83a4e0a2-4bf4-4a01-847d-e8ce417e86b6";
    const reset: ProgressEvent = {
      kind: "reset",
      deviceId: windows,
      clock: 4,
      scopeId: "part",
      resetId,
    };
    const windowsEvents = [
      reading(windows, 1, "passage-30"),
      reading(windows, 2, "passage-35"),
      { kind: "visit", deviceId: windows, clock: 3, position },
      reset,
    ] satisfies ProgressEvent[];
    const androidEvents = [reading(android, 11, "passage-31")];
    const reread: ProgressEvent = {
      kind: "observe",
      deviceId: android,
      clock: 12,
      samples: [
        {
          unitId: "passage-30",
          elapsedMs: READING_TIME_MS,
          coverage: 1,
          afterReset: resetId,
        },
      ],
    };

    function upload(
      deviceId: string,
      events: ProgressEvent[],
      sentThrough: number,
      expectedVersion: number,
    ) {
      const batch = nextProgressBatch(
        editionKey,
        fingerprint,
        { deviceId, events },
        { sentThrough },
      );
      const body = new TextDecoder().decode(batch?.bytes);
      expect(JSON.parse(body)).toHaveProperty("schemaVersion", expectedVersion);
      return body;
    }

    const history = upload(windows, windowsEvents.slice(0, -1), 0, 1);
    const resetBatch = upload(windows, windowsEvents, 3, 4);
    const offline = upload(android, androidEvents, 0, 1);
    const androidBefore = await projectProgressBatches(
      androidIndex,
      editionKey,
      [history, offline],
    );
    expect(
      summarizeProgress(androidIndex, androidBefore).sections.part?.status,
    ).toBe("complete");

    const windowsAfter = await projectProgressBatches(
      windowsIndex,
      editionKey,
      [history, resetBatch, offline],
    );
    expect(windowsAfter.last).toEqual(position);
    expect(windowsAfter.observations).toEqual({
      "passage-35": { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    });
    expect(
      summarizeProgress(windowsIndex, windowsAfter).sections.part,
    ).toMatchObject({ status: "unstarted", percent: 0 });

    const afterReset = upload(android, [...androidEvents, reread], 11, 4);
    const androidAfter = await projectProgressBatches(
      androidIndex,
      editionKey,
      [history, offline, resetBatch, afterReset],
    );
    const windowsSynchronized = await projectProgressBatches(
      windowsIndex,
      editionKey,
      [afterReset, history, offline, resetBatch, afterReset],
    );
    expect(windowsSynchronized).toEqual(androidAfter);
    expect(windowsSynchronized.last).toEqual(position);
    expect(
      summarizeProgress(windowsIndex, windowsSynchronized).sections,
    ).toMatchObject({
      "chapter-30": { status: "partial", percent: 25 },
      "chapter-31": { status: "unstarted", percent: 0 },
      "chapter-35": { status: "complete", percent: 100 },
    });
  });

  it("permet de rejouer un transfert interrompu sans modifier la projection locale", async () => {
    const localBatch = encodeBatch(windows, [
      reading(windows, 1, "passage-30"),
    ]);
    const remoteBatch = encodeBatch(android, [
      reading(android, 1, "passage-35"),
    ]);
    const local = await projectProgressBatches(index, editionKey, [localBatch]);
    const before = structuredClone(local);

    await expect(
      projectProgressBatches(index, editionKey, [
        localBatch,
        remoteBatch.slice(0, -2),
      ]),
    ).rejects.toThrow("Lot de progression invalide.");
    expect(local).toEqual(before);
    expect(
      await projectProgressBatches(index, editionKey, [localBatch]),
    ).toEqual(before);
    const retry = await projectProgressBatches(index, editionKey, [
      localBatch,
      remoteBatch,
    ]);
    expect(retry.observations["passage-30"]).toBeDefined();
    expect(retry.observations["passage-35"]).toBeDefined();
  });

  it("rejette le lot d’une autre édition même si les identifiants de blocs concordent", async () => {
    const wrongBatch = encodeBatch(
      android,
      [reading(android, 1, "passage-30")],
      otherEditionKey,
    );
    await expect(
      projectProgressBatches(index, editionKey, [wrongBatch]),
    ).rejects.toThrow(/autre édition/u);
    const local = await projectProgressBatches(index, editionKey, []);
    expect(local.observations).toEqual({});
  });
});
