import {
  BOOK_SCOPE,
  EMPTY_PROGRESS,
  FULL_COVERAGE,
  changeMode,
  observeReadings,
  readingSampleMatchesReset,
  resetReading,
  setLastConsultation,
  type ProgressState,
  type ReadingIndex,
  type ReadingMode,
  type ReadingPosition,
  type ReadingSample,
} from "./progress";

export const maxProgressEditionDistance = 2 ** 31 - 1;
export const maxProgressObjectBytes = 768_000;

interface EventIdentity {
  readonly deviceId: string;
  readonly clock: number;
}

interface ResetOrigin extends EventIdentity {
  /** Number of edition replacements between the reset and this edition. */
  readonly distance?: number;
}

export type ProgressEvent = EventIdentity &
  (
    | { readonly kind: "observe"; readonly samples: readonly ReadingSample[] }
    | { readonly kind: "migrate"; readonly samples: readonly ReadingSample[] }
    | { readonly kind: "recover"; readonly samples: readonly ReadingSample[] }
    | {
        readonly kind: "reset";
        readonly scopeId: string;
        readonly resetId: string;
        readonly inherited?: ResetOrigin;
      }
    | {
        readonly kind: "mode";
        readonly scopeId: string;
        readonly mode: ReadingMode;
        readonly inherited?: true;
      }
    | {
        readonly kind: "visit";
        readonly position: ReadingPosition;
        readonly inherited?: true;
      }
  );

export function isInheritedProgressEvent(event: ProgressEvent): boolean {
  return "inherited" in event && event.inherited !== undefined;
}

function mergeMigratedSample(
  samples: Map<string, ReadingSample>,
  sample: ReadingSample,
) {
  const { unitId, elapsedMs, coverage } = sample;
  if (
    !Number.isFinite(elapsedMs) ||
    elapsedMs <= 0 ||
    !Number.isSafeInteger(coverage) ||
    coverage < 1 ||
    coverage > FULL_COVERAGE
  )
    return;
  const previous = samples.get(unitId);
  samples.set(
    unitId,
    previous
      ? {
          unitId,
          elapsedMs: Math.max(previous.elapsedMs, elapsedMs),
          coverage: previous.coverage | coverage,
        }
      : sample,
  );
}

function inheritedState(
  index: ReadingIndex,
  journal: readonly ProgressEvent[],
): ProgressState {
  const candidates = new Map<string, ReadingMode>();
  for (const event of journal) {
    if (event.kind === "mode" && event.inherited)
      candidates.set(event.scopeId, event.mode);
  }
  if (!candidates.size) return EMPTY_PROGRESS;

  // Snapshot modes coexist by scope. Only explicit commands reset descendants.
  const modes = new Map<string, ReadingMode>();
  for (const id of [BOOK_SCOPE, ...index.sections.map(({ id }) => id)]) {
    const mode = candidates.get(id);
    if (mode !== undefined) modes.set(id, mode);
  }
  return { ...EMPTY_PROGRESS, modes: Object.fromEntries(modes) };
}

export function mergeProgressEvents(
  index: ReadingIndex,
  events: readonly ProgressEvent[],
): ProgressState {
  const journal = uniqueEvents(events).sort(compareEvents);
  // Resolve the winning reset before reading evidence from devices that may have
  // continued offline with an obsolete token and a greater logical clock.
  let initial = inheritedState(index, journal);
  for (const event of journal)
    if (event.kind === "reset")
      initial = resetReading(
        index,
        initial,
        event.scopeId,
        event.resetId,
        event.inherited !== undefined,
      );

  const migrations = new Map<string, ReadingSample>();
  for (const event of journal)
    if (event.kind === "migrate")
      for (const sample of event.samples)
        if (readingSampleMatchesReset(index, initial, sample))
          mergeMigratedSample(migrations, sample);
  const projected = applyReadingHistory(
    index,
    observeReadings(index, initial, [...migrations.values()]),
    journal,
  );
  return restoreResetTracking(index, projected);
}

export function restoreResetTracking(
  index: ReadingIndex,
  state: ProgressState,
) {
  const { resets } = state;
  if (!resets) return state;
  // Legacy overrides have no reading token. They can still affect siblings
  // and ancestors, but a reset branch must be able to resume reading in auto.
  let current = state;
  for (const id of [BOOK_SCOPE, ...index.sections.map(({ id }) => id)])
    if (Object.hasOwn(resets, id))
      current = changeMode(index, current, id, "auto");
  return current;
}

function applyReadingHistory(
  index: ReadingIndex,
  initial: ProgressState,
  journal: readonly ProgressEvent[],
) {
  let state = initial;
  let samples: ReadingSample[] = [];
  for (const event of journal) {
    switch (event.kind) {
      case "observe":
        for (const sample of event.samples)
          if (readingSampleMatchesReset(index, state, sample, true))
            samples.push(sample);
        break;
      case "recover":
        state = observeReadings(
          index,
          observeReadings(index, state, samples),
          event.samples.filter((sample) =>
            readingSampleMatchesReset(index, state, sample),
          ),
          true,
        );
        samples = [];
        break;
      case "mode":
        if (!event.inherited)
          state = changeMode(index, state, event.scopeId, event.mode);
        break;
      case "visit":
        state = setLastConsultation(index, state, event.position);
        break;
    }
  }
  return observeReadings(index, state, samples);
}

function uniqueEvents(events: readonly ProgressEvent[]) {
  const unique = new Map<string, ProgressEvent>();
  for (const event of events) {
    if (!event.deviceId) throw new Error("Identifiant d’appareil manquant.");
    if (!Number.isSafeInteger(event.clock) || event.clock < 1)
      throw new RangeError("Valeur d’horloge logique invalide.");
    const identity = JSON.stringify([event.deviceId, event.clock]);
    const previous = unique.get(identity);
    if (!previous) unique.set(identity, event);
    else if (!samePayload(previous, event))
      throw new Error("Événements incompatibles pour la même identité.");
  }
  return [...unique.values()];
}

function compareEvents(left: ProgressEvent, right: ProgressEvent) {
  const inheritanceOrder =
    Number(isInheritedProgressEvent(right)) -
    Number(isInheritedProgressEvent(left));
  if (inheritanceOrder) return inheritanceOrder;
  return (
    compareResetOrigins(resetOrigin(left), resetOrigin(right)) ||
    compareIdentity(left, right)
  );
}

function compareResetOrigins(left: ResetOrigin, right: ResetOrigin) {
  return (
    (right.distance ?? 1) - (left.distance ?? 1) || compareIdentity(left, right)
  );
}

function resetOrigin(event: ProgressEvent): ResetOrigin {
  return event.kind === "reset" ? (event.inherited ?? event) : event;
}

function compareIdentity(left: EventIdentity, right: EventIdentity) {
  if (left.clock !== right.clock) return left.clock - right.clock;
  if (left.deviceId === right.deviceId) return 0;
  return left.deviceId < right.deviceId ? -1 : 1;
}

function samePayload(left: ProgressEvent, right: ProgressEvent): boolean {
  if ("samples" in left)
    return (
      "samples" in right &&
      right.kind === left.kind &&
      sameSamples(left.samples, right.samples)
    );
  if (left.kind === "reset")
    return right.kind === "reset" && sameReset(left, right);
  if (left.kind === "mode")
    return right.kind === "mode" && sameMode(left, right);
  return right.kind === "visit" && sameVisit(left, right);
}

function sameReset(
  left: Extract<ProgressEvent, { kind: "reset" }>,
  right: Extract<ProgressEvent, { kind: "reset" }>,
) {
  return (
    left.scopeId === right.scopeId &&
    left.resetId === right.resetId &&
    sameResetOrigin(left.inherited, right.inherited)
  );
}

function sameResetOrigin(
  left: ResetOrigin | undefined,
  right: ResetOrigin | undefined,
) {
  if (!left || !right) return left === right;
  return compareResetOrigins(left, right) === 0;
}

function sameMode(
  left: Extract<ProgressEvent, { kind: "mode" }>,
  right: Extract<ProgressEvent, { kind: "mode" }>,
) {
  return (
    left.scopeId === right.scopeId &&
    left.mode === right.mode &&
    left.inherited === right.inherited
  );
}

function sameVisit(
  left: Extract<ProgressEvent, { kind: "visit" }>,
  right: Extract<ProgressEvent, { kind: "visit" }>,
) {
  return (
    left.inherited === right.inherited &&
    samePosition(left.position, right.position)
  );
}

function sameSamples(
  left: readonly ReadingSample[],
  right: readonly ReadingSample[],
) {
  return (
    left.length === right.length &&
    left.every((sample, i) => {
      const other = right[i]!;
      return (
        sample.unitId === other.unitId &&
        Object.is(sample.elapsedMs, other.elapsedMs) &&
        Object.is(sample.coverage, other.coverage) &&
        sample.afterReset === other.afterReset
      );
    })
  );
}

function samePosition(left: ReadingPosition, right: ReadingPosition) {
  return (
    left.fragmentId === right.fragmentId &&
    left.blockId === right.blockId &&
    left.anchor === right.anchor
  );
}
