import { describe, expect, it } from "vitest";
import {
  createPassageHistory,
  type PassageHistoryPoint,
} from "../src/reader/passage-history";

function point(fragmentId: string, offsetPx = 0): PassageHistoryPoint {
  return {
    position: {
      editionKey: "edition",
      fragmentId,
      blockId: fragmentId + "-paragraph",
      offsetPx,
      offsetRatio: offsetPx / 100,
      blockHeight: 100,
    },
    trail: [],
  };
}

describe("historique des passages", () => {
  it("retrouve le point quitté dans les deux sens", () => {
    const navigation = createPassageHistory();
    navigation.record(point("source", 43), point("destination"));

    expect(navigation.canMove(-1)).toBe(true);
    expect(navigation.move(-1, point("destination", 71))).toEqual(
      point("source", 43),
    );
    expect(navigation.move(1, point("source", 20))).toEqual(
      point("destination", 71),
    );
    expect(navigation.move(-1, point("destination", 52))).toEqual(
      point("source", 20),
    );
  });

  it("remplace les entrées suivantes après un nouveau saut depuis le passé", () => {
    const navigation = createPassageHistory();
    navigation.record(point("source"), point("initial"));
    navigation.move(-1, point("initial"));

    navigation.record(point("source"), point("nouveau"));
    expect(navigation.canMove(1)).toBe(false);
    expect(navigation.move(-1, point("nouveau"))).toEqual(point("source"));
    expect(navigation.move(1, point("source"))).toEqual(point("nouveau"));
  });

  it("ramène l’état d'un onglet avec ses renvois et ses ancres", () => {
    const navigation = createPassageHistory();
    const before = {
      ...point("source", 32),
      anchor: "appel",
      trail: [{ fragment: "ailleurs", anchor: "note" }],
    };
    navigation.record(before, point("destination"));
    const snapshot = navigation.snapshot();

    navigation.restore();
    expect(navigation.canMove(-1)).toBe(false);
    expect(navigation.move(1, point("autre ouvrage"))).toBeUndefined();
    navigation.restore(snapshot);
    expect(navigation.move(-1, point("destination"))).toEqual(before);
    expect(snapshot?.cursor).toBe(1);
  });

  it("ignore les positions identiques et borne les entrées", () => {
    const navigation = createPassageHistory();
    navigation.record(point("source"), point("source"));
    expect(navigation.snapshot()).toBeUndefined();

    for (let index = 0; index < 70; index++)
      navigation.record(point(String(index)), point(String(index + 1)));
    expect(navigation.snapshot()?.entries).toHaveLength(50);
    for (let index = 0; index < 49; index++)
      expect(navigation.move(-1, point(String(70 - index)))).toBeDefined();
    expect(navigation.canMove(-1)).toBe(false);
  });
});
