import {
  BOOK_SCOPE,
  observeReadings,
  readingSamplesWithReset,
  type ProgressState,
  type ReadingIndex,
  type ReadingSample,
} from "./progress";

function recoverableModes(
  index: ReadingIndex,
  current: ProgressState["modes"],
  archived: ProgressState["modes"],
) {
  const protectedScopes = new Set(Object.keys(current));
  for (const { id, parentId } of index.sections)
    if (protectedScopes.has(parentId ?? BOOK_SCOPE)) protectedScopes.add(id);
  return Object.fromEntries(
    Object.entries(archived).filter(([id]) => !protectedScopes.has(id)),
  );
}

function archivedSamples(state: ProgressState): ReadingSample[] {
  return Object.entries(state.observations).map(([unitId, observed]) => ({
    ...observed,
    unitId,
  }));
}

function recoverableSamples(
  index: ReadingIndex,
  current: ProgressState,
  archived: ProgressState,
) {
  const samples = archivedSamples(archived);
  const effective = readingSamplesWithReset(index, archived, samples);
  return readingSamplesWithReset(index, current, samples).filter(
    ({ afterReset }, offset) =>
      afterReset === undefined || afterReset === effective[offset]?.afterReset,
  );
}

export function archiveContributions(
  index: ReadingIndex,
  current: ProgressState,
  archived: ProgressState,
  recoverObservations: boolean,
): ProgressState {
  let observations: ProgressState["observations"] = {};
  if (recoverObservations) {
    const restored = observeReadings(
      index,
      current,
      recoverableSamples(index, current, archived),
      true,
    );
    observations = Object.fromEntries(
      Object.entries(archived.observations).filter(
        ([unitId]) =>
          restored.observations[unitId] !== current.observations[unitId],
      ),
    );
  }
  return {
    observations,
    modes: recoverableModes(index, current.modes, archived.modes),
    ...(!current.last && archived.last ? { last: archived.last } : {}),
  };
}

export function mergeArchivedSnapshot(
  index: ReadingIndex,
  current: ProgressState,
  archived: ProgressState,
): ProgressState {
  const fallback = archiveContributions(index, current, archived, false);
  return observeReadings(
    index,
    {
      ...current,
      modes: { ...fallback.modes, ...current.modes },
      ...(fallback.last ? { last: fallback.last } : {}),
    },
    recoverableSamples(index, current, archived),
    true,
  );
}
