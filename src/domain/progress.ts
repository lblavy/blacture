export const BOOK_SCOPE = "@book";
export const READING_TIME_MS = 8_000;
const readingBandCount = 4;
export const FULL_COVERAGE = (1 << readingBandCount) - 1;
export const COMPLETION_RATIO = 0.95;

export type ReadingMode = "auto" | "read" | "unread";
export type ReadingStatus = "empty" | "unstarted" | "partial" | "complete";

export interface ReadingUnit {
  id: string;
  weight: number;
}

export interface ReadingSection {
  id: string;
  parentId: string | null;
  fragmentIds: readonly string[];
}

export interface ReadingIndex {
  /** Canonical pre-order from the edition manifest, with each parent before its descendants. */
  readonly sections: readonly ReadingSection[];
  readonly fragments: Readonly<Record<string, readonly ReadingUnit[]>>;
}

export interface ReadingPosition {
  fragmentId: string;
  blockId?: string;
  anchor?: string;
}

export interface ReadingObservation {
  elapsedMs: number;
  coverage: number;
}

export interface ReadingSample extends ReadingObservation {
  unitId: string;
  afterReset?: string;
}

export interface ProgressState {
  observations: Readonly<Record<string, ReadingObservation>>;
  modes: Readonly<Record<string, ReadingMode>>;
  last?: ReadingPosition;
  resets?: Readonly<Record<string, string>>;
  inheritedResets?: Readonly<Record<string, true>>;
}

export const EMPTY_PROGRESS: ProgressState = Object.freeze({
  observations: Object.freeze({}),
  modes: Object.freeze({}),
});

export interface ReadingSummary {
  status: ReadingStatus;
  percent: number;
  ownWeight: number;
  ownReadWeight: number;
  totalWeight: number;
  readWeight: number;
  remainingWeight: number;
}

export interface ProgressSummary {
  book: ReadingSummary;
  sections: Record<string, ReadingSummary>;
  firstUnread?: ReadingPosition;
}

interface IndexedUnit extends ReadingUnit {
  fragmentId: string;
  sectionId: string;
}

interface IndexedSection {
  id: string;
  parentId: string;
  units: IndexedUnit[];
  weight: number;
}

interface PreparedIndex {
  sections: Map<string, IndexedSection>;
  children: Map<string, string[]>;
  fragments: Set<string>;
  units: Map<string, IndexedUnit>;
}

const preparedEditions = new WeakMap<ReadingIndex, PreparedIndex>();

function ownValue<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function prepare(index: ReadingIndex): PreparedIndex {
  const existing = preparedEditions.get(index);
  if (existing) return existing;
  const edition: PreparedIndex = {
    sections: new Map(),
    children: new Map(),
    fragments: new Set(),
    units: new Map(),
  };
  for (const section of index.sections) addSection(edition, index, section);
  preparedEditions.set(index, edition);
  return edition;
}

function addSection(
  edition: PreparedIndex,
  index: ReadingIndex,
  section: ReadingSection,
) {
  if (section.id === BOOK_SCOPE || edition.sections.has(section.id)) return;
  const parentId =
    section.parentId !== null && edition.sections.has(section.parentId)
      ? section.parentId
      : BOOK_SCOPE;
  const indexed: IndexedSection = {
    id: section.id,
    parentId,
    units: [],
    weight: 0,
  };
  edition.sections.set(indexed.id, indexed);
  const children = edition.children.get(parentId) ?? [];
  children.push(indexed.id);
  edition.children.set(parentId, children);
  for (const fragmentId of section.fragmentIds) {
    if (edition.fragments.has(fragmentId)) continue;
    edition.fragments.add(fragmentId);
    addUnits(
      edition,
      indexed,
      fragmentId,
      ownValue(index.fragments, fragmentId) ?? [],
    );
  }
}

function addUnits(
  edition: PreparedIndex,
  section: IndexedSection,
  fragmentId: string,
  units: readonly ReadingUnit[],
) {
  for (const unit of units) {
    if (
      !Number.isFinite(unit.weight) ||
      unit.weight <= 0 ||
      edition.units.has(unit.id)
    )
      continue;
    const indexed = { ...unit, sectionId: section.id, fragmentId };
    section.units.push(indexed);
    section.weight += indexed.weight;
    edition.units.set(indexed.id, indexed);
  }
}

function elapsed(value: number) {
  return Number.isFinite(value) && value > 0
    ? Math.min(READING_TIME_MS, value)
    : 0;
}

function coverageMask(value: number) {
  return Number.isSafeInteger(value) && value > 0 ? value & FULL_COVERAGE : 0;
}

export function isUnitComplete(observation?: ReadingObservation): boolean {
  return (
    observation !== undefined &&
    elapsed(observation.elapsedMs) === READING_TIME_MS &&
    coverageMask(observation.coverage) === FULL_COVERAGE
  );
}

function elapsedAfterSample(
  prior: number,
  duration: number,
  absolute: boolean,
) {
  return absolute
    ? Math.max(prior, duration)
    : Math.min(READING_TIME_MS, prior + duration);
}

function addSample(
  previous: ReadingObservation | undefined,
  sample: ReadingSample,
  absolute: boolean,
): ReadingObservation | undefined {
  const duration = elapsed(sample.elapsedMs);
  const mask = coverageMask(sample.coverage);
  if (duration === 0 || mask === 0) return previous;
  const prior = elapsed(previous?.elapsedMs ?? 0);
  const next = {
    elapsedMs: elapsedAfterSample(prior, duration, absolute),
    coverage: coverageMask(previous?.coverage ?? 0) | mask,
  };
  return previous?.elapsedMs === next.elapsedMs &&
    previous.coverage === next.coverage
    ? previous
    : next;
}

export function observeReadings(
  index: ReadingIndex,
  state: ProgressState,
  samples: readonly ReadingSample[],
  absolute = false,
): ProgressState {
  const { units } = prepare(index);
  const updates = new Map<string, ReadingObservation>();
  for (const sample of samples) {
    if (!units.has(sample.unitId)) continue;
    const previous =
      updates.get(sample.unitId) ?? ownValue(state.observations, sample.unitId);
    const next = addSample(previous, sample, absolute);
    if (next && next !== previous) updates.set(sample.unitId, next);
  }
  if (updates.size === 0) return state;
  return {
    ...state,
    observations: { ...state.observations, ...Object.fromEntries(updates) },
  };
}

export function observeReading(
  index: ReadingIndex,
  state: ProgressState,
  unitId: string,
  elapsedMs: number,
  coverage: number,
): ProgressState {
  return observeReadings(index, state, [{ unitId, elapsedMs, coverage }]);
}

export function changeMode(
  index: ReadingIndex,
  state: ProgressState,
  scopeId: string,
  mode: ReadingMode,
): ProgressState {
  if (scopeId === BOOK_SCOPE)
    return { ...state, modes: { [BOOK_SCOPE]: mode } };
  const { sections, children } = prepare(index);
  if (!sections.has(scopeId)) return state;
  const modes = { ...state.modes, [scopeId]: mode };
  for (const id of descendantSections(children, scopeId)) delete modes[id];
  return { ...state, modes };
}

function* descendantSections(
  children: PreparedIndex["children"],
  scopeId: string,
) {
  const pending = [...(children.get(scopeId) ?? [])].reverse();
  while (pending.length) {
    const id = pending.pop()!;
    yield id;
    const nested = children.get(id) ?? [];
    for (let offset = nested.length - 1; offset >= 0; offset--)
      pending.push(nested[offset]!);
  }
}

function observationsOutsideScope(
  sections: PreparedIndex["sections"],
  scopedIds: readonly string[],
  previous: ProgressState["observations"],
) {
  const observations = { ...previous };
  for (const id of scopedIds)
    for (const { id: unitId } of sections.get(id)?.units ?? [])
      delete observations[unitId];
  return observations;
}

export function resetReading(
  index: ReadingIndex,
  state: ProgressState,
  scopeId: string,
  resetId: string,
  inherited = false,
): ProgressState {
  const { sections, children } = prepare(index);
  if (!resetId || (scopeId !== BOOK_SCOPE && !sections.has(scopeId)))
    return state;

  const resets = { ...state.resets, [scopeId]: resetId };
  const inheritedResets = { ...state.inheritedResets };
  if (inherited) inheritedResets[scopeId] = true;
  else delete inheritedResets[scopeId];
  const descendants = [...descendantSections(children, scopeId)];
  for (const id of descendants) {
    delete resets[id];
    delete inheritedResets[id];
  }
  const next = {
    ...changeMode(index, state, scopeId, "auto"),
    observations: observationsOutsideScope(
      sections,
      [scopeId, ...descendants],
      state.observations,
    ),
    resets,
  };
  if (Object.keys(inheritedResets).length)
    next.inheritedResets = inheritedResets;
  else delete next.inheritedResets;
  return next;
}

export function completedScopeSamples(
  index: ReadingIndex,
  scopeId: string,
): ReadingSample[] {
  const { sections, children } = prepare(index);
  const samples: ReadingSample[] = [];
  for (const id of [scopeId, ...descendantSections(children, scopeId)])
    for (const { id: unitId } of sections.get(id)?.units ?? [])
      samples.push({
        unitId,
        elapsedMs: READING_TIME_MS,
        coverage: FULL_COVERAGE,
      });
  return samples;
}

function blockResetScope(
  edition: PreparedIndex,
  resets: NonNullable<ProgressState["resets"]>,
  unitId: string,
) {
  let id = edition.units.get(unitId)?.sectionId;
  while (id !== undefined) {
    if (Object.hasOwn(resets, id)) return id;
    id = edition.sections.get(id)?.parentId;
  }
  return undefined;
}

function resetScopeForUnit(
  index: ReadingIndex,
  state: ProgressState,
  unitId: string,
) {
  return state.resets && blockResetScope(prepare(index), state.resets, unitId);
}

export function readingSamplesWithReset(
  index: ReadingIndex,
  state: ProgressState,
  samples: readonly ReadingSample[],
): ReadingSample[] {
  return samples.map(({ unitId, elapsedMs, coverage }) => {
    const scope = resetScopeForUnit(index, state, unitId);
    const afterReset = scope === undefined ? undefined : state.resets?.[scope];
    const sample = { unitId, elapsedMs, coverage };
    return afterReset === undefined ? sample : { ...sample, afterReset };
  });
}

export function readingSampleMatchesReset(
  index: ReadingIndex,
  state: ProgressState,
  sample: ReadingSample,
  allowReadingAfterInherited = false,
): boolean {
  const scope = resetScopeForUnit(index, state, sample.unitId);
  if (scope === undefined) return sample.afterReset === undefined;
  return (
    sample.afterReset === state.resets?.[scope] ||
    (allowReadingAfterInherited &&
      state.inheritedResets !== undefined &&
      ownValue(state.inheritedResets, scope) === true)
  );
}

export function setLastConsultation(
  index: ReadingIndex,
  state: ProgressState,
  position: ReadingPosition,
): ProgressState {
  const { fragments, units } = prepare(index);
  if (!fragments.has(position.fragmentId)) return state;
  const last: ReadingPosition = { fragmentId: position.fragmentId };
  if (
    position.blockId &&
    units.get(position.blockId)?.fragmentId === position.fragmentId
  )
    last.blockId = position.blockId;
  if (position.anchor) last.anchor = position.anchor;
  return samePosition(state.last, last) ? state : { ...state, last };
}

function samePosition(
  previous: ReadingPosition | undefined,
  next: ReadingPosition,
) {
  return (
    previous?.fragmentId === next.fragmentId &&
    previous.blockId === next.blockId &&
    previous.anchor === next.anchor
  );
}

interface AutomaticReading {
  started: boolean;
  readWeight: number;
  completedWeight: number;
}

function coveredFraction(mask: number) {
  let coveredBands = 0;
  for (let remaining = mask; remaining > 0; remaining >>>= 1)
    coveredBands += remaining & 1;
  return coveredBands / readingBandCount;
}

function summarizeObservations(edition: PreparedIndex, state: ProgressState) {
  const sections = new Map<string, AutomaticReading>();
  for (const [id, observation] of Object.entries(state.observations)) {
    const unit = edition.units.get(id);
    const duration = elapsed(observation.elapsedMs);
    const mask = coverageMask(observation.coverage);
    if (!unit || duration === 0 || mask === 0) continue;
    const reading = sections.get(unit.sectionId) ?? {
      started: true,
      readWeight: 0,
      completedWeight: 0,
    };
    if (duration === READING_TIME_MS) {
      reading.readWeight += unit.weight * coveredFraction(mask);
      if (mask === FULL_COVERAGE) reading.completedWeight += unit.weight;
    }
    sections.set(unit.sectionId, reading);
  }
  return sections;
}

interface AccumulatedReading {
  mode: ReadingMode;
  started: boolean;
  ownWeight: number;
  ownReadWeight: number;
  ownCompletedWeight: number;
  totalWeight: number;
  readWeight: number;
  incompleteChild: boolean;
  descendantRemainingWeight: number;
}

function explicitMode(
  modes: ProgressState["modes"],
  id: string,
): ReadingMode | undefined {
  const explicit = ownValue(modes, id);
  return explicit === "auto" || explicit === "read" || explicit === "unread"
    ? explicit
    : undefined;
}

export function effectiveMode(
  index: ReadingIndex,
  state: ProgressState,
  scopeId: string,
): ReadingMode {
  const { sections } = prepare(index);
  for (
    let section = sections.get(scopeId);
    section;
    section = sections.get(section.parentId)
  ) {
    const mode = explicitMode(state.modes, section.id);
    if (mode) return mode;
  }
  return explicitMode(state.modes, BOOK_SCOPE) ?? "auto";
}

function ownReading(
  mode: ReadingMode,
  weight: number,
  automatic?: AutomaticReading,
): AccumulatedReading {
  const measured = mode === "auto" ? automatic : undefined;
  const readWeight = mode === "read" ? weight : (measured?.readWeight ?? 0);
  const started = readWeight > 0 || measured?.started === true;
  return {
    mode,
    started,
    ownWeight: weight,
    ownReadWeight: readWeight,
    ownCompletedWeight:
      mode === "read" ? weight : (measured?.completedWeight ?? 0),
    totalWeight: weight,
    readWeight,
    incompleteChild: false,
    descendantRemainingWeight: 0,
  };
}

function ownComplete(reading: AccumulatedReading) {
  return (
    reading.ownWeight === 0 ||
    reading.ownCompletedWeight >= COMPLETION_RATIO * reading.ownWeight
  );
}

function stateOf(reading: AccumulatedReading): ReadingStatus {
  if (reading.totalWeight === 0) return "empty";
  if (ownComplete(reading) && !reading.incompleteChild) return "complete";
  return reading.started ? "partial" : "unstarted";
}

function remainingWeight(reading: AccumulatedReading) {
  const ownRemaining = ownComplete(reading)
    ? 0
    : reading.ownWeight - reading.ownReadWeight;
  return ownRemaining + reading.descendantRemainingWeight;
}

function presentSummary(reading: AccumulatedReading): ReadingSummary {
  const { ownWeight, ownReadWeight, totalWeight, readWeight } = reading;
  const status = stateOf(reading);
  const share = totalWeight > 0 ? (100 * readWeight) / totalWeight : 0;
  const percent =
    status === "complete"
      ? 100
      : share < 1
        ? share
        : Math.min(99, Math.floor(share));
  return {
    status,
    percent,
    ownWeight,
    ownReadWeight,
    totalWeight,
    readWeight,
    remainingWeight: remainingWeight(reading),
  };
}

function addChild(parent: AccumulatedReading, child: AccumulatedReading) {
  parent.started ||= child.started;
  parent.totalWeight += child.totalWeight;
  parent.readWeight += child.readWeight;
  parent.descendantRemainingWeight += remainingWeight(child);
  parent.incompleteChild ||=
    child.totalWeight > 0 && stateOf(child) !== "complete";
}

function findFirstUnread(
  section: IndexedSection,
  reading: AccumulatedReading,
  observations: ProgressState["observations"],
): ReadingPosition | undefined {
  if (ownComplete(reading)) return undefined;
  const unit = section.units.find(
    ({ id }) =>
      reading.mode === "unread" || !isUnitComplete(ownValue(observations, id)),
  );
  return unit && { fragmentId: unit.fragmentId, blockId: unit.id };
}

export function summarizeProgress(
  index: ReadingIndex,
  state: ProgressState,
): ProgressSummary {
  const edition = prepare(index);
  const automatic = summarizeObservations(edition, state);
  const book = ownReading(explicitMode(state.modes, BOOK_SCOPE) ?? "auto", 0);
  const readings = new Map([[BOOK_SCOPE, book]]);
  let firstUnread: ReadingPosition | undefined;
  for (const section of edition.sections.values()) {
    const parent = readings.get(section.parentId)!;
    const reading = ownReading(
      explicitMode(state.modes, section.id) ?? parent.mode,
      section.weight,
      automatic.get(section.id),
    );
    readings.set(section.id, reading);
    firstUnread ??= findFirstUnread(section, reading, state.observations);
  }
  for (const section of [...edition.sections.values()].reverse()) {
    addChild(readings.get(section.parentId)!, readings.get(section.id)!);
  }
  readings.delete(BOOK_SCOPE);
  const sections = Object.fromEntries(
    Array.from(
      readings,
      ([id, reading]) => [id, presentSummary(reading)] as const,
    ),
  );
  return {
    book: presentSummary(book),
    sections,
    ...(firstUnread ? { firstUnread } : {}),
  };
}
