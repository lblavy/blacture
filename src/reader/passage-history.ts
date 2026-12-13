import type { ReadingTabPosition } from "../domain/reading-tabs";
import type { ReturnPoint } from "./route";

export interface PassageHistoryPoint {
  position: ReadingTabPosition;
  trail: ReturnPoint[];
  anchor?: string;
}

export interface PassageHistorySnapshot {
  readonly entries: readonly PassageHistoryPoint[];
  readonly cursor: number;
}

const historyLimit = 50;

function samePoint(left: PassageHistoryPoint, right: PassageHistoryPoint) {
  const a = left.position;
  const b = right.position;
  return (
    a.fragmentId === b.fragmentId &&
    a.blockId === b.blockId &&
    left.anchor === right.anchor &&
    Math.abs(a.offsetPx - b.offsetPx) <= 1
  );
}

export function createPassageHistory() {
  let state: PassageHistorySnapshot = { entries: [], cursor: -1 };

  function canMove(direction: -1 | 1) {
    const destination = state.cursor + direction;
    return destination >= 0 && destination < state.entries.length;
  }

  return {
    canMove,
    record(origin: PassageHistoryPoint, destination: PassageHistoryPoint) {
      if (origin.position.editionKey !== destination.position.editionKey)
        return;
      if (samePoint(origin, destination)) return;
      const entries = [
        ...state.entries.slice(0, Math.max(0, state.cursor)),
        origin,
        destination,
      ].slice(-historyLimit);
      state = { entries, cursor: entries.length - 1 };
    },
    move(direction: -1 | 1, current: PassageHistoryPoint) {
      if (!canMove(direction)) return;
      const entries = [...state.entries];
      entries[state.cursor] = current;
      const cursor = state.cursor + direction;
      state = { entries, cursor };
      return entries[cursor];
    },
    snapshot() {
      return state.entries.length > 0 ? state : undefined;
    },
    restore(snapshot?: PassageHistorySnapshot) {
      state = snapshot ?? { entries: [], cursor: -1 };
    },
  };
}
