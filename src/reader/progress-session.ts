import {
  BOOK_SCOPE,
  FULL_COVERAGE,
  READING_TIME_MS,
  changeMode,
  completedScopeSamples,
  effectiveMode,
  isUnitComplete,
  observeReadings,
  readingSampleMatchesReset,
  readingSamplesWithReset,
  resetReading,
  setLastConsultation,
  summarizeProgress,
  type ProgressState,
  type ReadingIndex,
  type ReadingMode,
  type ReadingPosition,
  type ReadingSample as ProgressSample,
} from "../domain/progress";
import { restoreResetTracking } from "../domain/progress-sync";
import { setStatusMessage } from "../status-message";
import {
  readManifest,
  readProgress,
  readReadingIndex,
  updateProgress,
  type CatalogEntry,
  type CatalogProgress,
  type Manifest,
} from "../storage";
import type { ProgressChange } from "../sync/local-progress";
import {
  watchReading,
  type ReadingSample,
  type TraversalSample,
} from "./reading-observer";

export interface ProgressControls {
  toolbar: HTMLElement;
  header?: HTMLElement;
  contents: HTMLElement;
  error: HTMLElement;
}

interface Passage {
  key: string;
  manifest: Manifest;
  position: ReadingPosition;
  fromScroll?: true;
}

type Summary = ReturnType<typeof summarizeProgress>;

interface ProgressUpdate {
  state: ProgressState;
  events?: readonly ProgressChange[];
}

interface SaveOptions {
  refreshSummary?: boolean;
  isRedundant?: (state: ProgressState) => boolean;
}

interface BookProgress {
  key: string;
  index: ReadingIndex;
  state: ProgressState;
  summary: Summary;
}

const labels = {
  empty: "Aucun passage à suivre",
  unstarted: "Non commencé",
  partial: "En cours",
  complete: "Terminé",
};

// Match the maximum sample count accepted by the Drive progress batch reader.
const maxSamplesPerEvent = 128;

export function partialProgressPercentLabel(percent: number) {
  return percent < 1 ? "< 1 %" : `${percent} %`;
}

export function progressLabel(
  value: Pick<CatalogProgress, "status" | "percent">,
) {
  const label = labels[value.status];
  return value.status === "partial"
    ? `${label} · ${partialProgressPercentLabel(value.percent)}`
    : label;
}

function samePosition(a: ReadingPosition | undefined, b: ReadingPosition) {
  return (
    a?.fragmentId === b.fragmentId &&
    a.blockId === b.blockId &&
    a.anchor === b.anchor
  );
}

function sameResets(previous: ProgressState, next: ProgressState) {
  if (previous.resets === next.resets) return true;
  const keys = Object.keys(previous.resets ?? {});
  return (
    keys.length === Object.keys(next.resets ?? {}).length &&
    keys.every((key) => previous.resets?.[key] === next.resets?.[key])
  );
}

function alreadyInPassage(last: ReadingPosition | undefined, passage: Passage) {
  return (
    passage.fromScroll === true &&
    last?.fragmentId === passage.position.fragmentId
  );
}

function visitEvents(
  previous: ProgressState,
  next: ProgressState,
): ProgressChange[] {
  return next.last && !samePosition(previous.last, next.last)
    ? [{ kind: "visit", position: next.last }]
    : [];
}

function legacyModeUpdate(
  index: ReadingIndex,
  previous: ProgressState,
  scopeId: string,
): ProgressUpdate {
  const cleared = changeMode(index, previous, scopeId, "auto");
  if (!needsLegacyCorrection(index, previous, scopeId, cleared))
    return { state: previous };
  const state = restoreResetTracking(index, cleared);
  return { state, events: [{ kind: "mode", scopeId, mode: "auto" }] };
}

function catalogSummary(
  state: ProgressState,
  summary: Summary,
): CatalogProgress {
  const { status, percent } = summary.book;
  return { status, percent, hasLast: Boolean(state.last) };
}

function traversalReadings(
  samples: readonly TraversalSample[],
): ProgressSample[] {
  const coverageByUnit = new Map<string, number>();
  for (const { id, coverage } of samples) {
    if (!Number.isSafeInteger(coverage) || coverage <= 0) continue;
    const mask = coverage & FULL_COVERAGE;
    if (mask) coverageByUnit.set(id, (coverageByUnit.get(id) ?? 0) | mask);
  }
  // The elapsed cap stores traversal credit in the existing journal format.
  return Array.from(coverageByUnit, ([unitId, coverage]) => ({
    unitId,
    elapsedMs: READING_TIME_MS,
    coverage,
  }));
}

function hasTraversalCredit(state: ProgressState, sample: ProgressSample) {
  const observation = state.observations[sample.unitId];
  return (
    observation?.elapsedMs === READING_TIME_MS &&
    (observation.coverage & sample.coverage) === sample.coverage
  );
}

function observationEvents(
  samples: readonly ProgressSample[],
): ProgressChange[] {
  const events: ProgressChange[] = [];
  for (let start = 0; start < samples.length; start += maxSamplesPerEvent)
    events.push({
      kind: "observe",
      samples: samples.slice(start, start + maxSamplesPerEvent),
    });
  return events;
}

function creditReadings(
  index: ReadingIndex,
  previous: ProgressState,
  readings: readonly ProgressSample[],
) {
  const state = observeReadings(index, previous, readings, true);
  const credited = readings.filter(
    ({ unitId }) =>
      state.observations[unitId] !== previous.observations[unitId],
  );
  return { state, events: observationEvents(credited) };
}

function needsLegacyCorrection(
  index: ReadingIndex,
  previous: ProgressState,
  scopeId: string,
  cleared: ProgressState,
) {
  return (
    effectiveMode(index, previous, scopeId) !== "auto" ||
    Object.entries(previous.modes).some(
      ([key, mode]) => mode !== "auto" && mode !== cleared.modes[key],
    )
  );
}

function completeScope(
  index: ReadingIndex,
  previous: ProgressState,
  scopeId: string,
): ProgressUpdate {
  const { state: basis, events = [] } = legacyModeUpdate(
    index,
    previous,
    scopeId,
  );
  const readings = readingSamplesWithReset(
    index,
    basis,
    completedScopeSamples(index, scopeId),
  );
  const completion = creditReadings(index, basis, readings);
  return { state: completion.state, events: [...events, ...completion.events] };
}

function correctionUpdate(
  index: ReadingIndex,
  previous: ProgressState,
  scopeId: string,
  mode: ReadingMode,
): ProgressUpdate {
  if (mode === "auto") return legacyModeUpdate(index, previous, scopeId);
  if (mode === "read") return completeScope(index, previous, scopeId);
  const resetId = crypto.randomUUID();
  const state = resetReading(index, previous, scopeId, resetId);
  return state === previous
    ? { state }
    : { state, events: [{ kind: "reset", scopeId, resetId }] };
}

export function createProgressSession(
  controls: ProgressControls,
  publish: (summary: Summary, modes: ProgressState["modes"]) => void,
  journalChanged: (consulted?: boolean) => void = () => {},
) {
  let current: Passage | undefined;
  let ready: BookProgress | undefined;
  let loading: { key: string; controller: AbortController } | undefined;
  let unwatch: (() => void) | undefined;
  let watchesWindow = false;
  let suspended = false;
  let skimming = false;
  let writes = Promise.resolve();
  let failedWrites = 0;

  async function commit(
    key: string,
    change: Parameters<typeof updateProgress>[1],
    markConsulted = false,
  ) {
    let recorded = false;
    const state = await updateProgress(
      key,
      (current, summary) => {
        const update = change(current, summary);
        recorded = Boolean(update.events?.length);
        return update;
      },
      { markConsulted },
    );
    if (markConsulted && state.last) journalChanged(true);
    else if (recorded) journalChanged();
    return state;
  }

  function save(
    session: BookProgress,
    change: (state: ProgressState) => ProgressUpdate,
    { refreshSummary = false, isRedundant }: SaveOptions = {},
  ) {
    writes = writes
      .then(async () => {
        if (isRedundant?.(session.state)) return;
        let summary: Summary | undefined;
        const state = await commit(session.key, (previous, previousSummary) => {
          const result = change(previous);
          const { state } = result;
          if (state === previous && !refreshSummary) return result;
          summary = summarizeProgress(session.index, state);
          const next = catalogSummary(state, summary);
          if (
            next.status === previousSummary?.status &&
            next.percent === previousSummary.percent &&
            next.hasLast === previousSummary.hasLast
          )
            return result;
          return { ...result, summary: next };
        });
        applySessionState(session, state);
        if (summary) session.summary = summary;
        if (ready === session && current?.key === session.key) {
          setStatusMessage(controls.error, "");
          publish(session.summary, session.state.modes);
        }
      })
      .catch(() => {
        failedWrites++;
        if (ready === session)
          setStatusMessage(
            controls.error,
            "Impossible d’enregistrer la progression locale.",
            true,
          );
      });
  }

  function observeTraversal(
    session: BookProgress,
    samples: readonly TraversalSample[],
  ) {
    const readings = readingSamplesWithReset(
      session.index,
      session.state,
      traversalReadings(samples),
    );
    if (!readings.length) return;
    save(
      session,
      (previous) =>
        creditReadings(
          session.index,
          previous,
          readings.filter((sample) =>
            readingSampleMatchesReset(session.index, previous, sample, true),
          ),
        ),
      {
        isRedundant: (state) =>
          readings.every((sample) => hasTraversalCredit(state, sample)),
      },
    );
  }

  function observe(
    session: BookProgress,
    passage: Passage,
    sample: ReadingSample,
  ) {
    const position = {
      fragmentId: sample.fragmentId ?? passage.position.fragmentId,
      blockId: sample.id,
    };
    const prior = session.state.observations[sample.id];
    const unchanged =
      session.state.last?.fragmentId === position.fragmentId &&
      session.state.last.blockId === sample.id;
    if (unchanged && (sample.elapsedMs === 0 || isUnitComplete(prior))) return;
    const readings = readingSamplesWithReset(session.index, session.state, [
      {
        unitId: sample.id,
        elapsedMs: Math.min(sample.elapsedMs, READING_TIME_MS),
        coverage: sample.coverage & FULL_COVERAGE,
      },
    ]);
    save(session, (previous) => {
      const positioned = setLastConsultation(session.index, previous, position);
      const state = readingSampleMatchesReset(
        session.index,
        previous,
        readings[0]!,
        true,
      )
        ? observeReadings(session.index, positioned, readings)
        : positioned;
      const events = visitEvents(previous, positioned);
      if (state !== positioned)
        events.push({ kind: "observe", samples: readings });
      return { state, events };
    });
  }

  function watchPassage(session: BookProgress, passage: Passage) {
    const unitsFor = (fragmentId: string) =>
      session.index.fragments[fragmentId] ?? [];
    const units = unitsFor(passage.position.fragmentId);
    watchesWindow =
      controls.contents.firstElementChild?.hasAttribute(
        "data-reader-fragment",
      ) === true;
    if (watchesWindow || units.length > 0) {
      unwatch = watchReading(
        controls.contents,
        controls.toolbar,
        units,
        (sample) => {
          if (current) observe(session, current, sample);
        },
        watchesWindow ? unitsFor : undefined,
        controls.header,
        (samples) => observeTraversal(session, samples),
      );
    }
  }

  function activate(session: BookProgress, passage: Passage) {
    if (suspended) return;
    publish(session.summary, session.state.modes);
    if (skimming) return;
    save(
      session,
      (previous) => {
        if (alreadyInPassage(previous.last, passage))
          return { state: previous };
        const state = setLastConsultation(
          session.index,
          previous,
          passage.position,
        );
        return { state, events: visitEvents(previous, state) };
      },
      { refreshSummary: true },
    );
    if (!unwatch) watchPassage(session, passage);
  }

  function rememberWhileIndexing(passage: Passage, markConsulted: boolean) {
    writes = writes
      .then(async () => {
        await commit(
          passage.key,
          (state, summary) => {
            if (
              alreadyInPassage(state.last, passage) ||
              samePosition(state.last, passage.position)
            )
              return { state };
            return {
              state: { ...state, last: passage.position },
              events: [{ kind: "visit", position: passage.position }],
              summary: {
                status: summary?.status ?? "unstarted",
                percent: summary?.percent ?? 0,
                hasLast: true,
              },
            };
          },
          markConsulted,
        );
      })
      .catch(() => {
        failedWrites++;
        if (current?.key === passage.key)
          setStatusMessage(
            controls.error,
            "Impossible d’enregistrer la dernière consultation.",
            true,
          );
      });
  }

  function stopWatch() {
    unwatch?.();
    unwatch = undefined;
    watchesWindow = false;
  }

  function applySessionState(session: BookProgress, state: ProgressState) {
    const passage = current;
    const restart =
      unwatch &&
      ready === session &&
      passage?.key === session.key &&
      !sameResets(session.state, state);
    if (restart) stopWatch();
    session.state = state;
    if (restart) watchPassage(session, passage);
  }

  function pause() {
    stopWatch();
    current = undefined;
  }

  function close() {
    pause();
    loading?.controller.abort();
    loading = undefined;
    ready = undefined;
    setStatusMessage(controls.error, "");
  }

  function staysInReadingWindow(passage: Passage) {
    return passage.fromScroll && watchesWindow && current?.key === passage.key;
  }

  function show(passage: Passage) {
    if (!staysInReadingWindow(passage)) pause();
    current = passage;
    if (ready?.key === passage.key) {
      activate(ready, passage);
      return;
    }
    if (!trackingPaused())
      rememberWhileIndexing(passage, loading?.key !== passage.key);
    if (loading?.key === passage.key) return;
    loading?.controller.abort();
    ready = undefined;
    setStatusMessage(controls.error, "");
    const controller = new AbortController();
    loading = { key: passage.key, controller };
    const signal = controller.signal;
    void Promise.all([
      readReadingIndex(passage.key, passage.manifest, signal),
      writes.then(() => readProgress(passage.key, signal)),
    ])
      .then(([index, state]) => {
        if (signal.aborted) return;
        ready = {
          key: passage.key,
          index,
          state,
          summary: summarizeProgress(index, state),
        };
        if (current?.key === passage.key) activate(ready, current);
      })
      .catch(() => {
        if (!signal.aborted) {
          const message = "Progression indisponible pour cet ouvrage.";
          setStatusMessage(controls.error, message, true);
        }
      })
      .finally(() => {
        if (loading?.controller === controller) loading = undefined;
      });
  }

  function trackingPaused() {
    return suspended || skimming;
  }

  function setSkimming(enabled: boolean) {
    if (skimming === enabled) return;
    skimming = enabled;
    if (enabled) {
      stopWatch();
      return;
    }
    if (!current || trackingPaused()) return;
    if (ready?.key === current.key) activate(ready, current);
    else rememberWhileIndexing(current, true);
  }

  function setMode(scope: string, mode: ReadingMode) {
    const session = ready;
    if (!session) return;
    if (mode === "unread") stopWatch();
    save(session, (previous) =>
      correctionUpdate(session.index, previous, scope, mode),
    );
    if (mode === "unread")
      void writes.then(() => {
        if (
          !trackingPaused() &&
          !unwatch &&
          current?.key === session.key &&
          ready === session
        )
          watchPassage(session, current);
      });
  }

  function setBookMode(entry: CatalogEntry, mode: ReadingMode) {
    const operation = writes.then(async () => {
      const manifest = await readManifest(entry.key);
      if (!manifest) throw new Error("Ouvrage indisponible sur cet appareil.");
      const index = await readReadingIndex(entry.key, manifest);
      await commit(entry.key, (previous) => {
        const result = correctionUpdate(index, previous, BOOK_SCOPE, mode);
        if (result.state === previous) return result;
        return {
          ...result,
          summary: catalogSummary(
            result.state,
            summarizeProgress(index, result.state),
          ),
        };
      });
    });
    // Keep later reader writes usable when the initiating library action fails.
    writes = operation.catch(() => {});
    return operation;
  }

  async function lastPosition(key: string, signal?: AbortSignal) {
    await writes;
    return (await readProgress(key, signal)).last;
  }

  function refresh() {
    const session = ready;
    if (!session) return writes;
    writes = writes
      .then(async () => {
        const state = await readProgress(session.key);
        if (ready !== session || current?.key !== session.key) return;
        applySessionState(session, state);
        session.summary = summarizeProgress(session.index, state);
        publish(session.summary, session.state.modes);
      })
      .catch(() => {
        if (ready === session)
          setStatusMessage(
            controls.error,
            "Progression indisponible pour cet ouvrage.",
            true,
          );
      });
    return writes;
  }

  async function bookmarkReading(
    key: string,
    manifest: Manifest,
    signal?: AbortSignal,
  ) {
    await writes;
    const [index, state] = await Promise.all([
      ready?.key === key
        ? ready.index
        : readReadingIndex(key, manifest, signal),
      readProgress(key, signal),
    ]);
    const { firstUnread, book } = summarizeProgress(index, state);
    return {
      index,
      firstUnread,
      complete: book.status === "complete",
    };
  }

  return {
    show,
    setMode,
    setBookMode,
    refresh,
    pause,
    setSkimming,
    suspend() {
      const wasReady = ready;
      suspended = true;
      stopWatch();
      return () => {
        suspended = false;
        if (trackingPaused() || !current || ready?.key !== current.key) return;
        if (ready === wasReady) watchPassage(ready, current);
        else activate(ready, current);
      };
    },
    close,
    lastPosition,
    bookmarkReading,
    settled: () => writes,
    get failedWrites() {
      return failedWrites;
    },
    dispose: close,
  };
}
