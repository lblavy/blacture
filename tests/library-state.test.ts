import { describe, expect, it } from "vitest";
import {
  decodeLibraryChanges,
  encodeLibraryChanges,
  maxLibraryDeltaCount,
  mergeLibraryChanges,
  type LibraryChange,
} from "../src/domain/library-state";

const first: LibraryChange = { kind: "visit", workId: "livre-a", at: 100 };
const latest: LibraryChange = { ...first, at: 125 };
const second: LibraryChange = { kind: "visit", workId: "livre-b", at: 110 };
const deleted: LibraryChange = { kind: "delete", workId: first.workId };

describe("changements de la bibliothèque commune", () => {
  it("converge dans les deux sens et rejoue sans rétablir les livres supprimés", () => {
    const left = [latest, second];
    const right = [first, deleted];
    const merged = [deleted, second];
    expect(mergeLibraryChanges(left, right)).toEqual(merged);
    expect(mergeLibraryChanges(right, left)).toEqual(merged);
    expect(mergeLibraryChanges(merged, [latest])).toEqual(merged);
    expect(mergeLibraryChanges([latest], [first])).toEqual([latest]);
  });

  it("échange des deltas stables et conserve leurs types", () => {
    const bytes = encodeLibraryChanges([second, deleted]);
    expect(bytes).toEqual(encodeLibraryChanges([deleted, second]));
    expect(decodeLibraryChanges(bytes)).toEqual([deleted, second]);
  });

  it.each([
    { kind: "visit", workId: "a", at: -1 },
    { kind: "visit", workId: "a", at: 1.5 },
    { kind: "visit", workId: "a", at: 1e99 },
    { kind: "visit", workId: "a".repeat(2049), at: 12 },
    { kind: "delete", workId: "" },
    { kind: "delete", workId: "a", at: 12 },
    { kind: "update", workId: "a" },
  ])("refuse une ligne de delta invalide %j", (record) => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ schemaVersion: 1, records: [record] }),
    );
    expect(() => decodeLibraryChanges(bytes)).toThrow(/bibliothèque/u);
  });

  it("refuse une version, une taille, et des réemplois d’identités invalides", () => {
    const encoder = new TextEncoder();
    for (const payload of [
      { schemaVersion: 2, records: [first] },
      { schemaVersion: 1, records: [first, latest] },
      { schemaVersion: 1, records: [] },
      {
        schemaVersion: 1,
        records: Array.from(
          { length: maxLibraryDeltaCount + 1 },
          (_, index) => ({
            ...second,
            workId: `work-${index}`,
          }),
        ),
      },
    ])
      expect(() =>
        decodeLibraryChanges(encoder.encode(JSON.stringify(payload))),
      ).toThrow(/bibliothèque/u);
    expect(() => decodeLibraryChanges(new Uint8Array(768_001))).toThrow(
      /bibliothèque/u,
    );
  });

  it("accepte un lot complet d’identités de la taille autorisée par les éditions", () => {
    const records = Array.from(
      { length: maxLibraryDeltaCount },
      (_, index) => ({
        ...second,
        workId: `${String(index).padStart(2, "0")}${"\u0000".repeat(2046)}`,
      }),
    );
    expect(decodeLibraryChanges(encodeLibraryChanges(records))).toEqual(
      records,
    );
  });
});
