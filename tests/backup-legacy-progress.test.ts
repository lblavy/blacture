import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { EMPTY_PROGRESS, observeReadings } from "../src/domain/progress";
import { mergeProgressEvents } from "../src/domain/progress-sync";
import { importMarkdown } from "../src/import";
import {
  indexFromBook,
  mergeBookBackup,
  readProgress,
  readProgressJournal,
  readRestoredProgressJournals,
  restoreBookBackup,
  updateProgress,
  type BookBackupSnapshot,
} from "../src/storage";

it("keeps overlapping reading time as a floor when a legacy restore meets a journal", async () => {
  const book = await importMarkdown(
    "# Halte\n\nLa passerelle relie les rives.",
  );
  const key = JSON.stringify([book.workId, book.editionId]);
  const index = indexFromBook(book);
  const fragment = book.sections[0]!.fragmentIds[0]!;
  const unitId = index.fragments[fragment]![0]!.id;
  const sample = { unitId, elapsedMs: 3_000, coverage: 3 };
  const progress = observeReadings(index, EMPTY_PROGRESS, [sample]);
  await restoreBookBackup({ book, progress, events: [] });
  const archived = {
    book,
    progress,
    events: [
      {
        kind: "observe",
        deviceId: "archived-reader",
        clock: 1,
        samples: [sample],
      },
    ],
  } satisfies BookBackupSnapshot;

  await mergeBookBackup(key, archived);
  expect((await readProgress(key)).observations[unitId]?.elapsedMs).toBe(3_000);

  const future = [{ ...sample, elapsedMs: 1_000 }];
  await updateProgress(key, (current) => ({
    state: observeReadings(index, current, future),
    events: [{ kind: "observe", samples: future }],
  }));
  expect(await mergeBookBackup(key, archived)).toEqual({ changed: false });
  const local = (await readProgressJournal(key))?.events ?? [];
  const restored = await readRestoredProgressJournals(key);
  const combined = mergeProgressEvents(index, [
    ...local,
    ...restored.flatMap(({ journal }) => journal.events),
  ]);
  expect(combined.observations[unitId]?.elapsedMs).toBe(4_000);
  expect(await readProgress(key)).toEqual(combined);
});
