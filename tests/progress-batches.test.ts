// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ReadingIndex } from "../src/domain/progress";
import {
  decodeProgressBatch,
  fingerprintProgressIndex,
  nextProgressBatch,
  projectProgressBatches,
} from "../src/sync/progress-batches";

const index: ReadingIndex = {
  sections: [{ id: "premier", parentId: null, fragmentIds: ["fragment"] }],
  fragments: { fragment: [{ id: "passage", weight: 100 }] },
};
const indexFingerprint = await fingerprintProgressIndex(index);
const edition = '["livre","edition"]';
const event = {
  deviceId: "appareil-a",
  clock: 1,
  kind: "observe" as const,
  samples: [{ unitId: "passage", elapsedMs: 2_000, coverage: 3 }],
};
const resetId = "1c072606-eb9e-4e50-8f05-d83787f5841d";
const reset = {
  kind: "reset" as const,
  deviceId: event.deviceId,
  clock: 2,
  scopeId: "premier",
  resetId,
};
const resumed = {
  ...event,
  clock: 3,
  samples: [{ ...event.samples[0]!, afterReset: resetId }],
};

function batch(events: unknown = [event], overrides = {}) {
  return JSON.stringify({
    schemaVersion: 1,
    editionKey: edition,
    indexFingerprint,
    deviceId: event.deviceId,
    events,
    ...overrides,
  });
}

describe("lots de progression sérialisés", () => {
  it("conserve l’identité d’origine d’une remise à zéro héritée", () => {
    const inherited = { deviceId: "edition-origine", clock: 60, distance: 2 };
    const inheritedReset = { ...reset, inherited };
    const encoded = nextProgressBatch(
      edition,
      indexFingerprint,
      { deviceId: event.deviceId, events: [inheritedReset] },
      { sentThrough: 0 },
    );
    const json = new TextDecoder().decode(encoded?.bytes);

    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 4 });
    expect(decodeProgressBatch(json, edition, indexFingerprint)).toEqual([
      inheritedReset,
    ]);
  });

  it.each([
    true,
    null,
    { deviceId: "", clock: 1 },
    { deviceId: "x".repeat(129), clock: 1 },
    { deviceId: "origine", clock: 0 },
    { deviceId: "origine", clock: 1.5 },
    { deviceId: "origine", clock: Number.MAX_SAFE_INTEGER },
    { deviceId: "origine", clock: 1, distance: 0 },
    { deviceId: "origine", clock: 1, distance: 1.5 },
    { deviceId: "origine", clock: 1, distance: 2 ** 31 },
  ])("refuse une identité héritée invalide : %j", (inherited) => {
    expect(() =>
      decodeProgressBatch(
        batch([{ ...reset, inherited }], { schemaVersion: 4 }),
        edition,
        indexFingerprint,
      ),
    ).toThrow(/progression invalide/u);
  });

  it("conserve la remise à zéro et les observations reprises dans un lot v4", () => {
    const journal = {
      deviceId: event.deviceId,
      events: [event, reset, resumed],
    };
    const encoded = nextProgressBatch(edition, indexFingerprint, journal, {
      sentThrough: 0,
    });
    const json = new TextDecoder().decode(encoded?.bytes);

    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 4 });
    expect(decodeProgressBatch(json, edition, indexFingerprint)).toEqual(
      journal.events,
    );
    expect(
      decodeProgressBatch(
        batch([resumed], { schemaVersion: 4 }),
        edition,
        indexFingerprint,
      ),
    ).toEqual([resumed]);
  });

  it("refuse les identifiants invalides et protège les lots de progression antérieurs", () => {
    for (const [invalidEvents, schemaVersion] of [
      [[{ ...reset, resetId: "autre" }], 4],
      [
        [
          {
            ...resumed,
            samples: [{ ...resumed.samples[0]!, afterReset: null }],
          },
        ],
        4,
      ],
      [[resumed], 1],
      [[resumed], 2],
      [[reset], 3],
      [[event], 4],
    ] as const) {
      expect(() =>
        decodeProgressBatch(
          batch(invalidEvents, { schemaVersion }),
          edition,
          indexFingerprint,
        ),
      ).toThrow(/progression invalide/u);
    }
  });

  it("projette des événements valides sans compter deux fois un lot rejoué", async () => {
    const inputs = [
      batch(),
      batch([
        {
          ...event,
          clock: 2,
          kind: "visit",
          position: { fragmentId: "fragment", blockId: "passage", anchor: "a" },
        },
        { ...event, clock: 3, kind: "mode", scopeId: "premier", mode: "read" },
      ]),
      batch(),
    ];
    expect(await projectProgressBatches(index, edition, inputs)).toEqual({
      observations: { passage: { elapsedMs: 2_000, coverage: 3 } },
      modes: { premier: "read" },
      last: { fragmentId: "fragment", blockId: "passage", anchor: "a" },
    });
  });

  it("laisse les lots ordinaires en version 1 et écrit les migrations en version 2", async () => {
    const migrated = { ...event, clock: 2, kind: "migrate" as const };
    const cursor = { sentThrough: 0 };
    const journal = { deviceId: event.deviceId, events: [event, migrated] };
    const first = nextProgressBatch(edition, indexFingerprint, journal, {
      ...cursor,
      pendingThrough: 1,
    });
    const second = nextProgressBatch(
      edition,
      indexFingerprint,
      journal,
      cursor,
    );
    const decoder = new TextDecoder();
    const recent = decoder.decode(second?.bytes);
    expect(JSON.parse(decoder.decode(first?.bytes))).toMatchObject({
      schemaVersion: 1,
    });
    expect(JSON.parse(recent)).toMatchObject({
      schemaVersion: 2,
      events: [event, migrated],
    });
    expect(
      await projectProgressBatches(index, edition, [batch(), recent]),
    ).toMatchObject({
      observations: { passage: { elapsedMs: 4_000, coverage: 3 } },
    });
  });

  it("utilise la version 2 pour une commande héritée sans observation migrée", async () => {
    const inherited = {
      kind: "mode" as const,
      deviceId: event.deviceId,
      clock: 6,
      scopeId: "premier",
      mode: "unread" as const,
      inherited: true as const,
    };
    const encoded = nextProgressBatch(
      edition,
      indexFingerprint,
      {
        deviceId: event.deviceId,
        events: [inherited],
      },
      { sentThrough: 0 },
    );
    const json = new TextDecoder().decode(encoded?.bytes);
    expect(JSON.parse(json)).toMatchObject({
      schemaVersion: 2,
      events: [inherited],
    });
    const correction = {
      ...inherited,
      inherited: undefined,
      clock: 1,
      mode: "read",
    };
    await expect(
      projectProgressBatches(index, edition, [json, batch([correction])]),
    ).resolves.toMatchObject({ modes: { premier: "read" } });
  });

  it("encode une récupération en v3, préserve la lecture suivante et reste idempotent après rejeu", async () => {
    const restored = {
      ...event,
      kind: "recover" as const,
      clock: 2,
      samples: [{ unitId: "passage", elapsedMs: 3_000, coverage: 4 }],
    };
    const continued = {
      ...event,
      clock: 3,
      samples: [{ unitId: "passage", elapsedMs: 500, coverage: 8 }],
    };
    const encoded = nextProgressBatch(
      edition,
      indexFingerprint,
      { deviceId: event.deviceId, events: [restored] },
      { sentThrough: 0 },
    );
    const payload = new TextDecoder().decode(encoded?.bytes);
    expect(JSON.parse(payload)).toMatchObject({
      schemaVersion: 3,
      events: [restored],
    });
    await expect(
      projectProgressBatches(index, edition, [
        batch([continued]),
        payload,
        batch(),
        payload,
      ]),
    ).resolves.toMatchObject({
      observations: { passage: { elapsedMs: 3_500, coverage: 15 } },
    });
    await expect(
      projectProgressBatches(index, edition, [
        batch([restored], { schemaVersion: 2 }),
      ]),
    ).rejects.toThrow("Lot de progression invalide.");
  });

  it("isole les éditions et refuse un événement attribué à un autre appareil", async () => {
    await expect(
      projectProgressBatches(index, edition, [
        batch([event], { editionKey: "autre" }),
      ]),
    ).rejects.toThrow(/édition/u);
    await expect(
      projectProgressBatches(index, edition, [
        batch([{ ...event, deviceId: "autre" }]),
      ]),
    ).rejects.toThrow("Lot de progression invalide.");
  });

  it.each([
    "{",
    "null",
    "[]",
    batch([event], { schemaVersion: 3 }),
    batch([{ ...event, kind: "migrate" }]),
    batch([{ ...event, kind: "migrate", samples: [] }], { schemaVersion: 2 }),
    batch([
      {
        ...event,
        kind: "mode",
        scopeId: "premier",
        mode: "read",
        inherited: true,
      },
    ]),
    batch(
      [
        {
          ...event,
          kind: "mode",
          scopeId: "premier",
          mode: "read",
          inherited: false,
        },
      ],
      { schemaVersion: 2 },
    ),
    batch([{ ...event, inherited: true }], { schemaVersion: 2 }),
    batch([event], { deviceId: "" }),
    batch([event], { deviceId: "a".repeat(129) }),
    batch([]),
    batch(Array.from({ length: 501 }, () => event)),
    batch([null]),
    batch([{ ...event, clock: 0 }]),
    batch([{ ...event, clock: 1.25 }]),
    batch([{ ...event, kind: "remove" }]),
    batch([{ ...event, kind: "mode", scopeId: "premier", mode: "override" }]),
    batch([
      {
        ...event,
        kind: "visit",
        position: { fragmentId: "fragment", anchor: 2 },
      },
    ]),
    batch([{ ...event, samples: [] }]),
    batch([
      {
        ...event,
        samples: [{ unitId: "passage", elapsedMs: 2_000, coverage: 16 }],
      },
    ]),
    batch([
      {
        ...event,
        samples: [{ unitId: "passage", elapsedMs: 8_001, coverage: 1 }],
      },
    ]),
    batch([{ ...event, clock: Number.MAX_SAFE_INTEGER }]),
  ])("refuse une entrée non conforme", async (json) => {
    await expect(
      projectProgressBatches(index, edition, [json]),
    ).rejects.toThrow("Lot de progression invalide.");
  });

  it("refuse un fichier trop gros avant le décodage JSON", async () => {
    await expect(
      projectProgressBatches(index, edition, [" ".repeat(256_001)]),
    ).rejects.toThrow(/volumineux/u);
  });

  it("refuse un import de la même source dont les blocs de lecture diffèrent", async () => {
    const reimported: ReadingIndex = {
      ...index,
      fragments: { fragment: [{ id: "passage-réimporté", weight: 100 }] },
    };
    await expect(
      projectProgressBatches(reimported, edition, [batch()]),
    ).rejects.toThrow(/index/u);
  });
});
