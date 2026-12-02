import { describe, expect, it } from "vitest";
import {
  BOOK_SCOPE,
  EMPTY_PROGRESS,
  FULL_COVERAGE,
  READING_TIME_MS,
  changeMode,
  effectiveMode,
  summarizeProgress,
  type ReadingIndex,
} from "../src/domain/progress";
import {
  mergeProgressEvents,
  restoreResetTracking,
  type ProgressEvent,
} from "../src/domain/progress-sync";

const index: ReadingIndex = {
  sections: [
    { id: "part", parentId: null, fragmentIds: [] },
    { id: "section-30", parentId: "part", fragmentIds: ["fragment-30"] },
    { id: "section-35", parentId: "part", fragmentIds: ["fragment-35"] },
  ],
  fragments: {
    "fragment-30": [{ id: "passage-30", weight: 1 }],
    "fragment-35": [{ id: "passage-35", weight: 1 }],
  },
};

function observe(
  deviceId: string,
  clock: number,
  unitId: string,
  elapsedMs = READING_TIME_MS,
  coverage = FULL_COVERAGE,
) {
  return {
    deviceId,
    clock,
    kind: "observe" as const,
    samples: [{ unitId, elapsedMs, coverage }],
  };
}

describe("réinitialisation de la progression B16", () => {
  const reset = {
    kind: "reset",
    deviceId: "windows",
    clock: 3,
    scopeId: "section-30",
    resetId: "first",
  } satisfies ProgressEvent;

  it("retains real reads of the new edition after migration but excludes obsolete snapshots", () => {
    const inherited = {
      ...reset,
      clock: 60,
      inherited: { deviceId: "original", clock: 9 },
    } satisfies ProgressEvent;
    const actual = observe("android", 1, "passage-30", 1234, 1);
    const old = observe("android", 50, "passage-30");
    const postReset = {
      ...observe("windows", 61, "passage-30", 2021, 2),
      kind: "migrate",
      samples: [
        {
          unitId: "passage-30",
          elapsedMs: 2021,
          coverage: 2,
          afterReset: reset.resetId,
        },
      ],
    } satisfies ProgressEvent;
    const events = [
      inherited,
      actual,
      postReset,
      { ...old, kind: "migrate" as const },
      { ...old, clock: 51, kind: "recover" as const },
    ];
    const result = mergeProgressEvents(index, events);
    expect(result.inheritedResets).toEqual({ "section-30": true });
    expect(result.observations).toEqual({
      "passage-30": { elapsedMs: 3255, coverage: 3 },
    });
    const cleared = mergeProgressEvents(index, [
      ...events,
      { ...reset, resetId: "native" },
    ]);
    expect(cleared.resets).toEqual({ "section-30": "native" });
    expect(cleared.inheritedResets).toBeUndefined();
    expect(cleared.observations).toEqual({});
  });

  it("retains new readings recorded on a device with an earlier inherited reset", () => {
    const previous = {
      ...reset,
      inherited: { deviceId: "original", clock: 9 },
    } satisfies ProgressEvent;
    const latest = {
      ...previous,
      clock: 4,
      resetId: "latest",
      inherited: { deviceId: "original", clock: 10 },
    } satisfies ProgressEvent;
    const sample = {
      unitId: "passage-30",
      elapsedMs: 1200,
      coverage: 1,
      afterReset: previous.resetId,
    };
    const actual = {
      kind: "observe",
      deviceId: "android",
      clock: 30,
      samples: [sample],
    } satisfies ProgressEvent;
    const migrated = {
      ...actual,
      kind: "migrate",
      clock: 29,
      samples: [{ ...sample, coverage: 15 }],
    } satisfies ProgressEvent;
    const result = mergeProgressEvents(index, [
      latest,
      actual,
      migrated,
      previous,
    ]);
    expect(result.observations).toEqual({
      "passage-30": { elapsedMs: 1200, coverage: 1 },
    });
  });

  it("uses the original reset order when devices adopt the edition in reverse order", () => {
    const child = {
      ...reset,
      clock: 33,
      inherited: { deviceId: "original", clock: 2 },
    } satisfies ProgressEvent;
    const parent = {
      ...reset,
      clock: 1,
      scopeId: "part",
      resetId: "parent",
      inherited: { deviceId: "original", clock: 3 },
    } satisfies ProgressEvent;
    const result = mergeProgressEvents(index, [parent, child]);
    expect(result).toEqual(mergeProgressEvents(index, [child, parent]));
    expect(result.resets).toEqual({ part: "parent" });
    expect(result.inheritedResets).toEqual({ part: true });
    expect(() =>
      mergeProgressEvents(index, [
        child,
        { ...child, inherited: { ...child.inherited, clock: 4 } },
      ]),
    ).toThrow(/identité/u);
  });

  it("keeps a newer-edition child reset when an older ancestor has a greater clock", () => {
    const ancestor = {
      ...reset,
      scopeId: "part",
      resetId: "ancestor",
      inherited: { deviceId: "older", clock: 100, distance: 2 },
    } satisfies ProgressEvent;
    const child = {
      ...reset,
      clock: 1,
      inherited: { deviceId: "newer", clock: 2, distance: 1 },
    } satisfies ProgressEvent;
    const proof = {
      ...observe("android", 3, "passage-30", 1234, 1),
      kind: "migrate",
      samples: [
        {
          unitId: "passage-30",
          elapsedMs: 1234,
          coverage: 1,
          afterReset: child.resetId,
        },
      ],
    } satisfies ProgressEvent;
    const result = mergeProgressEvents(index, [child, proof, ancestor]);
    expect(result).toEqual(
      mergeProgressEvents(index, [ancestor, proof, child]),
    );
    expect(result.resets).toEqual({
      part: ancestor.resetId,
      "section-30": child.resetId,
    });
    expect(result.observations).toEqual({
      "passage-30": { elapsedMs: 1234, coverage: 1 },
    });
  });

  it("rétablit le suivi automatique local après modification d’un ancien réglage", () => {
    const resetState = mergeProgressEvents(index, [reset]);
    const forced = changeMode(index, resetState, "part", "read");
    const corrected = restoreResetTracking(index, forced);
    expect(corrected.modes).toEqual({ part: "read", "section-30": "auto" });
    expect(effectiveMode(index, corrected, "section-35")).toBe("read");
  });

  it("écarte migration, restauration et lecture périmées, même reçues après le reset", () => {
    const stale = observe("android", 10, "passage-30");
    const fresh = observe("windows", 4, "passage-30", 1234, 1);
    const events = [
      stale,
      { ...stale, clock: 11, kind: "migrate" as const },
      { ...stale, clock: 12, kind: "recover" as const },
      reset,
      {
        ...fresh,
        samples: [{ ...fresh.samples[0]!, afterReset: reset.resetId }],
      },
      observe("android", 1, "passage-35"),
      {
        kind: "mode",
        clock: 13,
        deviceId: "android",
        scopeId: "section-30",
        mode: "read",
      },
      {
        kind: "visit",
        clock: 14,
        deviceId: "android",
        position: { fragmentId: "fragment-30" },
      },
      reset,
    ] satisfies ProgressEvent[];
    const result = mergeProgressEvents(index, events);
    expect(result).toEqual(mergeProgressEvents(index, [...events].reverse()));
    expect(result.resets).toEqual({ "section-30": reset.resetId });
    expect(result.modes).toEqual({ "section-30": "auto" });
    expect(result.last).toEqual({ fragmentId: "fragment-30" });
    expect(result.observations).toEqual({
      "passage-30": { elapsedMs: 1234, coverage: 1 },
      "passage-35": { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    });
  });

  it("départage deux resets simultanés et ne rétablit pas la lecture liée au mauvais reset", () => {
    const parent = {
      ...reset,
      scopeId: "part",
      deviceId: "android",
      resetId: "second",
    };
    const parentReading = observe("android", 6, "passage-30");
    const siblingReading = observe("android", 7, "passage-35");
    const childReading = observe("windows", 8, "passage-30", 1234, 1);
    const tagged = (event: ReturnType<typeof observe>, afterReset: string) => ({
      ...event,
      samples: [{ ...event.samples[0]!, afterReset }],
    });
    const events = [
      parent,
      reset,
      tagged(parentReading, parent.resetId),
      tagged(siblingReading, parent.resetId),
      tagged(childReading, reset.resetId),
    ];
    const result = mergeProgressEvents(index, events);
    expect(result).toEqual(mergeProgressEvents(index, [...events].reverse()));
    expect(result.resets).toEqual({
      part: parent.resetId,
      "section-30": reset.resetId,
    });
    expect(result.observations).toEqual({
      "passage-30": { elapsedMs: 1234, coverage: 1 },
      "passage-35": { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    });
    expect(
      mergeProgressEvents(index, [tagged(childReading, reset.resetId)])
        .observations,
    ).toEqual({});
    expect(() =>
      mergeProgressEvents(index, [
        tagged(childReading, reset.resetId),
        tagged(childReading, parent.resetId),
      ]),
    ).toThrow(/identité/u);
    expect(() =>
      mergeProgressEvents(index, [reset, { ...reset, resetId: "other" }]),
    ).toThrow(/identité/u);
  });
});

describe("projection du journal de lecture B06", () => {
  it("conserve les deux passages acquis hors ligne dans chaque ordre d’arrivée", () => {
    const windows = observe("windows", 1, "passage-30");
    const android = observe("android", 1, "passage-35");
    const left = mergeProgressEvents(index, [windows, android]);
    const right = mergeProgressEvents(index, [android, windows]);
    expect(left).toEqual(right);
    expect(summarizeProgress(index, left).book).toMatchObject({
      status: "complete",
      readWeight: 2,
    });
  });

  it("rejoint le temps et la couverture des observations distinctes sans les recompter", () => {
    const windows = observe("windows", 2, "passage-30", 4_000, 0b0011);
    const retry: ProgressEvent = {
      samples: [{ coverage: 0b0011, unitId: "passage-30", elapsedMs: 4_000 }],
      kind: "observe",
      clock: 2,
      deviceId: "windows",
    };
    const android = observe("android", 6, "passage-30", 5_000, 0b1100);
    expect(mergeProgressEvents(index, [windows, retry]).observations).toEqual({
      "passage-30": { elapsedMs: 4_000, coverage: 0b0011 },
    });
    expect(
      mergeProgressEvents(index, [retry, android, windows, android])
        .observations,
    ).toEqual({
      "passage-30": { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    });
  });

  it("fusionne par maximum les lectures reprises, puis cumule les nouvelles observations", () => {
    const windows = {
      ...observe("windows", 2, "passage-30", 4_000, 0b0011),
      kind: "migrate" as const,
    };
    const android = {
      ...observe("android", 5, "passage-30", 5_000, 0b1100),
      kind: "migrate" as const,
    };
    const other = {
      ...observe("android", 6, "passage-35"),
      kind: "migrate" as const,
    };
    const newReading = observe("windows", 3, "passage-30", 2_000, 0b0100);
    const events = [newReading, windows, android, other, windows, newReading];
    expect(mergeProgressEvents(index, [windows, android]).observations).toEqual(
      {
        "passage-30": { elapsedMs: 5_000, coverage: FULL_COVERAGE },
      },
    );
    const merged = mergeProgressEvents(index, events);
    expect(merged).toEqual(mergeProgressEvents(index, [...events].reverse()));
    expect(merged.observations).toEqual({
      "passage-30": { elapsedMs: 7_000, coverage: FULL_COVERAGE },
      "passage-35": { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    });
    expect(summarizeProgress(index, merged).firstUnread?.blockId).toBe(
      "passage-30",
    );
  });

  it("refuse un rejeu qui change la provenance des observations", () => {
    const sample = observe("windows", 1, "passage-30");
    const migrated = { ...sample, kind: "migrate" as const };
    for (const events of [
      [migrated, sample],
      [sample, migrated],
    ])
      expect(() => mergeProgressEvents(index, events)).toThrow(/identité/u);
  });

  it("donne la priorité aux corrections et positions de la nouvelle édition", () => {
    const correction = {
      kind: "mode" as const,
      deviceId: "windows",
      clock: 2,
      scopeId: "section-30",
      mode: "unread" as const,
    };
    const position = {
      kind: "visit" as const,
      deviceId: "windows",
      clock: 4,
      position: { fragmentId: "fragment-35", blockId: "passage-35" },
    };
    const inherited = [
      {
        ...correction,
        deviceId: "android",
        clock: 90,
        inherited: true as const,
        mode: "read" as const,
      },
      {
        ...position,
        deviceId: "android",
        clock: 91,
        inherited: true as const,
        position: { fragmentId: "fragment-30", blockId: "passage-30" },
      },
    ];
    const result = mergeProgressEvents(index, [
      position,
      ...inherited,
      correction,
    ]);
    expect(result.modes).toEqual({ "section-30": "unread" });
    expect(result.last).toEqual(position.position);
    for (const event of [correction, position])
      expect(() =>
        mergeProgressEvents(index, [
          { ...event, inherited: true as const },
          event,
        ]),
      ).toThrow(/identité/u);
  });

  it("conserve le sens de réinitialisation parent/enfant et retrouve les observations en automatique", () => {
    const book: ProgressEvent = {
      kind: "mode",
      deviceId: "windows",
      clock: 2,
      scopeId: BOOK_SCOPE,
      mode: "read",
    };
    const child: ProgressEvent = {
      kind: "mode",
      deviceId: "android",
      clock: 3,
      scopeId: "section-35",
      mode: "unread",
    };
    const reset: ProgressEvent = {
      kind: "mode",
      deviceId: "windows",
      clock: 4,
      scopeId: "part",
      mode: "auto",
    };
    const sample = observe("android", 1, "passage-30");
    const beforeReset = mergeProgressEvents(index, [child, sample, book]);
    expect(effectiveMode(index, beforeReset, "section-35")).toBe("unread");
    const afterReset = mergeProgressEvents(index, [reset, child, sample, book]);
    expect(afterReset.modes).toEqual({ [BOOK_SCOPE]: "read", part: "auto" });
    expect(summarizeProgress(index, afterReset).firstUnread).toEqual({
      fragmentId: "fragment-35",
      blockId: "passage-35",
    });
  });

  it("fusionne les corrections héritées par niveau sans effacer les chapitres", () => {
    const parent: ProgressEvent = {
      kind: "mode",
      deviceId: "windows",
      clock: 1,
      scopeId: "part",
      mode: "read",
      inherited: true,
    };
    const child: ProgressEvent = {
      ...parent,
      clock: 2,
      scopeId: "section-35",
      mode: "unread",
    };
    const anotherParent = { ...parent, deviceId: "android", clock: 3 };
    const journal = [child, anotherParent, parent, child];
    const joined = mergeProgressEvents(index, journal);
    expect(joined).toEqual(mergeProgressEvents(index, [...journal].reverse()));
    expect(joined.modes).toEqual({ part: "read", "section-35": "unread" });
    expect(effectiveMode(index, joined, "section-35")).toBe("unread");

    const reset: ProgressEvent = {
      kind: "mode",
      deviceId: parent.deviceId,
      clock: parent.clock,
      scopeId: parent.scopeId,
      mode: "auto",
    };
    expect(
      mergeProgressEvents(index, [reset, child, anotherParent]).modes,
    ).toEqual({
      part: "auto",
    });
  });

  it("départage les corrections héritées concurrentes sur un même niveau", () => {
    const book: ProgressEvent = {
      kind: "mode",
      deviceId: "android",
      clock: 1,
      scopeId: BOOK_SCOPE,
      mode: "read",
      inherited: true,
    };
    const override = { ...book, deviceId: "windows", mode: "unread" as const };
    const absent = { ...book, scopeId: "absent", clock: 2 };
    for (const journal of [
      [book, override, absent],
      [override, absent, book],
    ])
      expect(mergeProgressEvents(index, journal).modes).toEqual({
        [BOOK_SCOPE]: "unread",
      });
  });

  it("départage des corrections concurrentes par identifiant ordinal", () => {
    const first: ProgressEvent = {
      kind: "mode",
      deviceId: "Z",
      clock: 1,
      scopeId: BOOK_SCOPE,
      mode: "read",
    };
    const second: ProgressEvent = {
      kind: "mode",
      deviceId: "a",
      clock: 1,
      scopeId: BOOK_SCOPE,
      mode: "unread",
    };
    expect(mergeProgressEvents(index, [second, first, second]).modes).toEqual({
      [BOOK_SCOPE]: "unread",
    });
  });

  it("mémorise une visite au chapitre 30 sans effacer l’acquis au chapitre 35", () => {
    const earlier: ProgressEvent = {
      kind: "visit",
      deviceId: "android",
      clock: 3,
      position: { fragmentId: "fragment-35", blockId: "passage-35" },
    };
    const later: ProgressEvent = {
      kind: "visit",
      deviceId: "windows",
      clock: 4,
      position: {
        fragmentId: "fragment-30",
        blockId: "passage-30",
        anchor: "note",
      },
    };
    const retry: ProgressEvent = {
      ...later,
      position: {
        anchor: "note",
        blockId: "passage-30",
        fragmentId: "fragment-30",
      },
    };
    const state = mergeProgressEvents(index, [
      later,
      observe("android", 1, "passage-35"),
      earlier,
      retry,
    ]);
    expect(state.last).toEqual(later.position);
    expect(state.observations).toEqual({
      "passage-35": { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    });
  });

  it("signale des charges différentes pour la même identité dans les deux ordres", () => {
    const first = observe("windows", 1, "passage-30");
    const second = observe("windows", 1, "passage-35");
    const malformedRetry: ProgressEvent = {
      kind: "visit",
      deviceId: "windows",
      clock: 1,
      position: { fragmentId: "fragment-30" },
    };
    for (const events of [
      [first, second],
      [second, first],
      [first, malformedRetry],
    ])
      expect(() => mergeProgressEvents(index, events)).toThrow(/identité/u);
  });

  it("rend l’état vide pour un journal vide et signale une horloge invalide", () => {
    expect(mergeProgressEvents(index, [])).toEqual(EMPTY_PROGRESS);
    for (const invalid of [NaN, 0, -1, 1.5, Infinity])
      expect(() =>
        mergeProgressEvents(index, [observe("a", invalid, "passage-30")]),
      ).toThrow(/horloge/u);
    expect(() =>
      mergeProgressEvents(index, [observe("", 1, "passage-30")]),
    ).toThrow(/appareil/u);
  });
});
