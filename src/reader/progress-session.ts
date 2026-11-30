import {
  BOOK_SCOPE,
  FULL_COVERAGE,
  READING_TIME_MS,
  changeMode,
  isUnitComplete,
  observeReading,
  setLastConsultation,
  summarizeProgress,
  type ProgressState,
  type ReadingIndex,
  type ReadingMode,
  type ReadingPosition,
} from "../domain/progress";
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
import { watchReading, type ReadingSample } from "./reading-observer";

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

export function progressLabel(
  value: Pick<CatalogProgress, "status" | "percent">,
) {
  const label = labels[value.status];
  return value.status === "partial" ? `${label} · ${value.percent} %` : label;
}

function samePosition(a: ReadingPosition | undefined, b: ReadingPosition) {
  return (
    a?.fragmentId === b.fragmentId &&
    a.blockId === b.blockId &&
    a.anchor === b.anchor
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

function sameModes(previous: ProgressState, next: ProgressState) {
  const keys = Object.keys(previous.modes);
  return (
    keys.length === Object.keys(next.modes).length &&
    keys.every((key) => previous.modes[key] === next.modes[key])
  );
}

function modeUpdate(
  index: ReadingIndex,
  previous: ProgressState,
  scopeId: string,
  mode: ReadingMode,
): ProgressUpdate {
  const state = changeMode(index, previous, scopeId, mode);
  if (sameModes(previous, state)) return { state: previous };
  return { state, events: [{ kind: "mode", scopeId, mode }] };
}

function catalogSummary(
  state: ProgressState,
  summary: Summary,
): CatalogProgress {
  const { status, percent } = summary.book;
  return { status, percent, hasLast: Boolean(state.last) };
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
  let suspended = false;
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
    refreshSummary = false,
  ) {
    writes = writes
      .then(async () => {
        let summary: Summary | undefined;
        session.state = await commit(
          session.key,
          (previous, previousSummary) => {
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
          },
        );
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
    save(session, (previous) => {
      const positioned = setLastConsultation(session.index, previous, position);
      const state = observeReading(
        session.index,
        positioned,
        sample.id,
        sample.elapsedMs,
        sample.coverage,
      );
      const events = visitEvents(previous, positioned);
      if (state !== positioned)
        events.push({
          kind: "observe",
          samples: [
            {
              unitId: sample.id,
              elapsedMs: Math.min(sample.elapsedMs, READING_TIME_MS),
              coverage: sample.coverage & FULL_COVERAGE,
            },
          ],
        });
      return { state, events };
    });
  }

  function watchPassage(session: BookProgress, passage: Passage) {
    const unitsFor = (fragmentId: string) =>
      session.index.fragments[fragmentId] ?? [];
    const units = unitsFor(passage.position.fragmentId);
    const usesWindow = controls.contents.firstElementChild?.hasAttribute(
      "data-reader-fragment",
    );
    if (usesWindow || units.length > 0) {
      unwatch = watchReading(
        controls.contents,
        controls.toolbar,
        units,
        (sample) => observe(session, passage, sample),
        usesWindow ? unitsFor : undefined,
        controls.header,
      );
    }
  }

  function activate(session: BookProgress, passage: Passage) {
    if (suspended) return;
    publish(session.summary, session.state.modes);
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
      true,
    );
    watchPassage(session, passage);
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

  function pause() {
    unwatch?.();
    unwatch = undefined;
    current = undefined;
  }

  function close() {
    pause();
    loading?.controller.abort();
    loading = undefined;
    ready = undefined;
    setStatusMessage(controls.error, "");
  }

  function show(passage: Passage) {
    pause();
    current = passage;
    if (ready?.key === passage.key) {
      activate(ready, passage);
      return;
    }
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

  function setMode(scope: string, mode: ReadingMode) {
    const session = ready;
    if (session)
      save(session, (previous) =>
        modeUpdate(session.index, previous, scope, mode),
      );
  }

  function setBookMode(entry: CatalogEntry, mode: ReadingMode) {
    const operation = writes.then(async () => {
      const manifest = await readManifest(entry.key);
      if (!manifest) throw new Error("Ouvrage indisponible sur cet appareil.");
      const index = await readReadingIndex(entry.key, manifest);
      await commit(entry.key, (previous) => {
        const result = modeUpdate(index, previous, BOOK_SCOPE, mode);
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
    pause,
    suspend() {
      const wasReady = ready;
      suspended = true;
      unwatch?.();
      unwatch = undefined;
      return () => {
        suspended = false;
        if (!current || ready?.key !== current.key) return;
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
