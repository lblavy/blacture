import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindDriveAccount,
  changeReadingTabs,
  deleteBookEverywhere,
  hasPendingDriveProgress,
  mergeReadingTabBatches,
  readReadingTabs,
  readReadingTabsSync,
  saveEdition,
} from "../src/storage";
import {
  mergeTabRecords,
  type ReadingTabPosition,
} from "../src/domain/reading-tabs";
import { importMarkdown } from "../src/import";

const position: ReadingTabPosition = {
  editionKey: '["one","edition"]',
  fragmentId: "chapter",
  blockId: "block",
  offsetRatio: 0.5,
  offsetPx: -8,
  blockHeight: 40,
};

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
});
afterEach(() => vi.unstubAllGlobals());

describe("reading tabs", () => {
  it("uses the time of a new opening even if another tab advanced the revision clock", async () => {
    await bindDriveAccount("reader");
    const now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const ahead = `${now + 3_600_000}-future`;
      await mergeReadingTabBatches("reader", [
        {
          digest: "future",
          records: [
            {
              workId: "other",
              kind: "open",
              opening: ahead,
              rank: ahead,
              revision: ahead,
            },
          ],
        },
      ]);
      const opened = (
        await changeReadingTabs({ kind: "open", workId: "one" })
      ).find(({ workId }) => workId === "one")!;
      const closed = await changeReadingTabs({
        kind: "close",
        ...opened,
        at: now + 10,
      });
      expect(closed.map(({ workId }) => workId)).toEqual(["other"]);
      const reopened = await changeReadingTabs({
        kind: "use",
        ...opened,
        at: now + 20,
      });
      expect(reopened.find(({ workId }) => workId === "one")).toMatchObject(
        opened,
      );
    } finally {
      clock.mockRestore();
    }
  });

  it("opens each work once and replaces a tab atomically at its original rank", async () => {
    await changeReadingTabs({ kind: "open", workId: "one", position });
    await changeReadingTabs({ kind: "open", workId: "two" });
    const same = await changeReadingTabs({
      kind: "open",
      workId: "two",
      replaces: "one",
    });
    expect(same.map(({ workId }) => workId)).toEqual(["one", "two"]);
    await changeReadingTabs({ kind: "open", workId: "three", replaces: "one" });
    expect((await readReadingTabs()).map(({ workId }) => workId)).toEqual([
      "three",
      "two",
    ]);
  });

  it("merges independent opens and preserves closures against late position writes", async () => {
    await bindDriveAccount("reader");
    const opened = (
      await changeReadingTabs({ kind: "open", workId: "one" })
    )[0]!;
    await changeReadingTabs({ kind: "position", ...opened, position });
    const remote = (await readReadingTabsSync("reader")).pending[0]!;
    await changeReadingTabs({ kind: "close", ...opened });
    const closed = (await readReadingTabsSync("reader")).pending[0]!;
    const other = { ...remote, workId: "two", position: undefined };
    const late = { ...remote, revision: "2850000000000-z" };
    expect(mergeTabRecords([closed], [late, other])).toEqual([closed, other]);
    expect(mergeTabRecords([late, other], [closed])).toEqual([closed, other]);
    await mergeReadingTabBatches("reader", [
      { digest: "remote", records: [late, other] },
    ]);
    expect((await readReadingTabs()).map(({ workId }) => workId)).toEqual([
      "two",
    ]);
    const reopened = await changeReadingTabs({ kind: "open", workId: "one" });
    expect(reopened.find(({ workId }) => workId === "one")?.opening).not.toBe(
      opened.opening,
    );
    await changeReadingTabs({ kind: "position", ...opened, position });
    expect(
      (await readReadingTabs()).find(({ workId }) => workId === "one")
        ?.position,
    ).toBeUndefined();
    expect(await hasPendingDriveProgress("reader")).toBe(true);
    await expect(readReadingTabsSync("other")).rejects.toThrow();
  });

  it("preserves a position written while an earlier snapshot is being uploaded", async () => {
    await bindDriveAccount("reader");
    const opened = (
      await changeReadingTabs({ kind: "open", workId: "one", position })
    )[0]!;
    const sent = (await readReadingTabsSync("reader")).pending;
    const latest = { ...position, offsetPx: 20 };
    await changeReadingTabs({ kind: "position", ...opened, position: latest });
    expect(
      await mergeReadingTabBatches("reader", [
        { digest: "sent", records: sent },
      ]),
    ).toBe(false);
    expect((await readReadingTabsSync("reader")).pending[0]?.position).toEqual(
      latest,
    );
    const newer = (await readReadingTabsSync("reader")).pending;
    await changeReadingTabs({ kind: "position", ...opened, position: latest });
    expect((await readReadingTabsSync("reader")).pending).toEqual(newer);
    await mergeReadingTabBatches("reader", [
      { digest: "newer", records: newer },
    ]);
    expect(await hasPendingDriveProgress("reader")).toBe(false);
    expect((await readReadingTabsSync("reader")).digests).toEqual([
      "sent",
      "newer",
    ]);
  });

  it.each([false, true])(
    "reopens the same rank regardless of whether the close was received first (%s)",
    async (receiveCloseFirst) => {
      await bindDriveAccount("reader");
      const [opened] = await changeReadingTabs({ kind: "open", workId: "one" });
      await changeReadingTabs({ kind: "open", workId: "two" });
      const record = (await readReadingTabsSync("reader")).records[0]!;
      const closedAt = Date.now() + 1000;
      const closed = {
        ...record,
        kind: "closed" as const,
        at: closedAt,
        revision: `${closedAt}-closed`,
      };
      const applyClose = () =>
        mergeReadingTabBatches("reader", [
          { digest: "close", records: [closed] },
        ]);

      if (receiveCloseFirst) await applyClose();
      await changeReadingTabs({
        kind: "use",
        ...opened!,
        at: closedAt + 1,
        position,
      });
      const reopened = (await readReadingTabsSync("reader")).records[0]!;
      if (!receiveCloseFirst) await applyClose();
      expect(await readReadingTabs()).toEqual([
        expect.objectContaining({ ...opened, position }),
        expect.objectContaining({ workId: "two" }),
      ]);
      expect(reopened).toMatchObject({
        opening: record.opening,
        rank: record.rank,
        at: closedAt + 1,
      });
      expect(mergeTabRecords([closed], [reopened])).toEqual([reopened]);
      expect(mergeTabRecords([reopened], [closed])).toEqual([reopened]);

      await changeReadingTabs({
        kind: "position",
        ...opened!,
        position: { ...position, offsetPx: 90 },
      });
      const scrolled = (await readReadingTabsSync("reader")).records[0]!;
      expect(scrolled.at).toBe(reopened.at);
      const newerClose = {
        ...closed,
        at: closedAt + 2,
        revision: `${closedAt + 2}-closed`,
      };
      expect(mergeTabRecords([newerClose], [scrolled])).toEqual([newerClose]);
      expect(mergeTabRecords([scrolled], [newerClose])).toEqual([newerClose]);
      await mergeReadingTabBatches("reader", [
        { digest: "new-close", records: [newerClose] },
      ]);
      await changeReadingTabs({ kind: "use", ...opened!, at: closedAt + 1 });
      await changeReadingTabs({ kind: "position", ...opened!, position });
      expect(await readReadingTabs()).toEqual([
        expect.objectContaining({ workId: "two" }),
      ]);
      expect(
        (await readReadingTabsSync("reader")).pending.map(
          ({ workId }) => workId,
        ),
      ).not.toContain("one");
    },
  );

  it("purges globally deleted books and ignores their old tab snapshots", async () => {
    await bindDriveAccount("reader");
    const book = await importMarkdown("# Carnet fictif\n\nUne lecture.");
    const { key } = await saveEdition(book);
    const [opened] = await changeReadingTabs({
      kind: "open",
      workId: book.workId,
    });
    const sent = (await readReadingTabsSync("reader")).pending;
    await deleteBookEverywhere(key);
    expect(await readReadingTabs()).toEqual([]);
    await mergeReadingTabBatches("reader", [{ digest: "sent", records: sent }]);
    expect(
      await changeReadingTabs({ kind: "open", workId: book.workId }),
    ).toEqual([]);
    expect(
      await changeReadingTabs({
        kind: "use",
        ...opened!,
        at: Date.now() + 1000,
      }),
    ).toEqual([]);
    expect((await readReadingTabsSync("reader")).pending).toEqual([]);
  });
});
