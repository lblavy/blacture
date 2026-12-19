import { afterEach, describe, expect, it, vi } from "vitest";
import { mountReadingTabs } from "../src/reading-tabs";
import type { ReadingTab, ReadingTabChange } from "../src/domain/reading-tabs";
import { readerHash } from "../src/reader/route";

const book = (id: string) => ({
  key: JSON.stringify([id, "edition"]),
  title: id,
  firstFragmentId: "first",
  resourceBytes: 0,
});

const position = (id: string, offsetPx: number) => ({
  editionKey: book(id).key,
  fragmentId: "first",
  blockId: "text",
  blockHeight: 1000,
  offsetPx,
  offsetRatio: offsetPx / 1000,
});

let mounted: ReturnType<typeof mountReadingTabs> | undefined;
afterEach(() => {
  mounted?.dispose();
  history.replaceState(null, "", location.pathname);
});

function fixture(reloadedBook?: string) {
  document.body.innerHTML = `<ul></ul><section id="reader"><p>Texte</p></section>`;
  const list = document.querySelector("ul")!;
  const contents = document.querySelector<HTMLElement>("#reader")!;
  const primaryContents = contents.querySelector("p")!;
  const records = new Map<string, ReadingTab>();
  const reader = {
    captureTab: vi.fn(),
    isComparingBooks: vi.fn().mockReturnValue(false),
    finishNoteBeforeLeaving: vi.fn().mockResolvedValue(true),
    showTab: vi.fn().mockResolvedValue(undefined),
    showTabLibrary: vi.fn().mockResolvedValue(undefined),
  };
  const tabRecords = () => Promise.resolve([...records.values()]);
  const change = vi.fn(async (edit: ReadingTabChange) => {
    if (edit.kind === "open") {
      if (edit.replaces) records.delete(edit.replaces);
      records.set(edit.workId, { workId: edit.workId, opening: edit.workId });
    } else if (edit.kind === "close") {
      records.delete(edit.workId);
    } else if (edit.kind === "use") {
      const current = records.get(edit.workId);
      records.set(edit.workId, {
        workId: edit.workId,
        opening: edit.opening,
        position: edit.position ?? current?.position,
      });
    } else {
      const current = records.get(edit.workId);
      if (current)
        records.set(edit.workId, { ...current, position: edit.position });
    }
    return tabRecords();
  });
  const report = vi.fn();
  const searchView = vi.fn();
  const searchClosed = vi.fn();
  mounted = mountReadingTabs(
    { list, contents, primaryContents },
    {
      reader,
      read: tabRecords,
      change,
      catalog: async () => [book("A"), book("B")],
      changed: vi.fn(),
      report,
      searchView,
      searchClosed,
    },
    reloadedBook,
  );
  const pick = (title: string) =>
    Array.from(list.querySelectorAll<HTMLButtonElement>("button")).find(
      (control) =>
        (control.getAttribute("aria-label") ?? control.textContent) === title,
    )!;
  return {
    tabs: mounted,
    contents,
    list,
    records,
    reader,
    pick,
    change,
    report,
    searchView,
    searchClosed,
  };
}

describe("reading tabs", () => {
  it("keeps a single local search tab and restores it without sharing a tab record", async () => {
    const { tabs, pick, searchView, searchClosed, change } = fixture();
    await tabs.openSearch();
    expect(pick("Recherche").getAttribute("aria-current")).toBe("page");
    expect(searchView).toHaveBeenLastCalledWith(true);
    expect(change).not.toHaveBeenCalled();
    await tabs.openSearch();
    await tabs.open(book("A"));
    expect(searchView).toHaveBeenLastCalledWith(false);
    pick("Recherche").click();
    await tabs.settled();
    expect(searchView).toHaveBeenLastCalledWith(true);
    expect(pick("Recherche").getAttribute("aria-current")).toBe("page");
    pick("Fermer l’onglet Recherche").click();
    await tabs.settled();
    expect(pick("Recherche")).toBeUndefined();
    expect(searchClosed).toHaveBeenCalledOnce();
    expect(pick("A").getAttribute("aria-current")).toBe("page");
  });

  it("opens a library match without overwriting the shared reading position", async () => {
    const { tabs, reader, records, pick } = fixture();
    await tabs.open(book("A"));
    reader.captureTab.mockReturnValue({ position: position("A", 200) });
    await tabs.openSearch();
    const destination = position("A", 0);
    const match = { query: "rivière", occurrence: 2 };
    expect(await tabs.openSearchMatch(destination, match)).toBe(true);
    expect(reader.showTab).toHaveBeenLastCalledWith(book("A"), {
      position: destination,
      skimming: true,
      librarySearch: match,
    });
    expect(records.get("A")?.position).toEqual(position("A", 200));
    expect(pick("Recherche")).toBeDefined();
  });

  it("hides search when browser history opens another reading route", async () => {
    const { tabs, searchView, pick } = fixture();
    await tabs.open(book("A"));
    await tabs.openSearch();
    tabs.routeChanged(book("A").key);
    await tabs.settled();
    expect(searchView).toHaveBeenLastCalledWith(false);
    expect(pick("A").getAttribute("aria-current")).toBe("page");
    await tabs.openSearch();
    tabs.routeChanged();
    await tabs.settled();
    expect(searchView).toHaveBeenLastCalledWith(false);
    expect(pick("Bibliothèque").getAttribute("aria-current")).toBe("page");
  });
  it("lists comparison candidates and uses the saved viewport of open tabs", async () => {
    const { tabs, reader, pick } = fixture();
    await tabs.open(book("B"));
    reader.captureTab.mockReturnValue({ position: position("B", 210) });
    await tabs.open(book("A"));

    expect(await tabs.comparisonBooks()).toEqual([
      { entry: book("B"), isOpen: true, position: position("B", 210) },
    ]);
    expect(pick("A").getAttribute("aria-current")).toBe("page");
  });

  it.each([true, false])(
    "continues at the exact comparison destination in a tab (already open: %s)",
    async (alreadyOpen) => {
      const { tabs, reader, pick, records, change } = fixture();
      if (alreadyOpen) await tabs.open(book("B"));
      await tabs.open(book("A"));
      reader.captureTab.mockReturnValue({ position: position("A", 91) });
      const destination = position("B", 340);

      expect(await tabs.openAt(destination)).toBe(true);
      expect(pick("B").getAttribute("aria-current")).toBe("page");
      expect(reader.showTab).toHaveBeenLastCalledWith(book("B"), {
        position: destination,
      });
      expect(records.get("A")?.position).toEqual(position("A", 91));
      expect(records.get("B")?.position).toEqual(destination);
      expect(
        change.mock.calls.filter(
          ([edit]) => edit.kind === "open" && edit.workId === "B",
        ),
      ).toHaveLength(1);
    },
  );

  it("keeps the active tab when adoption can no longer use the original comparison", async () => {
    const { tabs, reader, pick, change } = fixture();
    await tabs.open(book("A"));
    change.mockClear();

    expect(await tabs.openAt(position("B", 250), book("B").key)).toBe(false);
    expect(await tabs.openAt(position("removed", 250), book("A").key)).toBe(
      false,
    );
    reader.finishNoteBeforeLeaving.mockResolvedValue(false);
    expect(await tabs.openAt(position("B", 250), book("A").key)).toBe(false);

    expect(pick("A").getAttribute("aria-current")).toBe("page");
    expect(pick("B")).toBeUndefined();
    expect(change).not.toHaveBeenCalled();
  });

  it("does not refresh the shared tab use while comparing two books", async () => {
    const { tabs, reader, contents, pick, records, change } = fixture();
    await tabs.open(book("A"));
    records.set("B", { workId: "B", opening: "B" });
    records.delete("A");
    await tabs.refresh();
    reader.isComparingBooks.mockReturnValue(true);
    contents.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 }));
    pick("B").click();
    await tabs.settled();

    expect(pick("A")).toBeUndefined();
    expect(
      change.mock.calls.some(
        ([edit]) => edit.kind === "use" && edit.workId === "A",
      ),
    ).toBe(false);
  });

  it("waits for the note save before activating another tab", async () => {
    const { tabs, reader, pick } = fixture();
    await tabs.open(book("A"));
    let finish!: (saved: boolean) => void;
    reader.finishNoteBeforeLeaving.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
    );

    pick("Bibliothèque").click();
    await vi.waitFor(() =>
      expect(reader.finishNoteBeforeLeaving).toHaveBeenCalledTimes(2),
    );
    expect(reader.showTabLibrary).not.toHaveBeenCalled();
    expect(pick("A").getAttribute("aria-current")).toBe("page");
    finish(true);
    await tabs.settled();
    expect(pick("Bibliothèque").getAttribute("aria-current")).toBe("page");
  });

  it.each(["switch", "close", "open"] as const)(
    "keeps the active book if the note blocks a tab %s",
    async (action) => {
      const { tabs, reader, pick, records } = fixture();
      await tabs.open(book("A"));
      reader.finishNoteBeforeLeaving.mockResolvedValue(false);
      if (action === "switch") pick("Bibliothèque").click();
      else if (action === "close") pick("Fermer l’onglet A").click();
      else await tabs.open(book("B"));
      await tabs.settled();
      expect(pick("A").getAttribute("aria-current")).toBe("page");
      expect([...records.keys()]).toEqual(["A"]);
      expect(reader.showTabLibrary).not.toHaveBeenCalled();
    },
  );

  it("reactivates an existing book and keeps the pinned library tab", async () => {
    const { tabs, reader, pick, change } = fixture();
    await tabs.open(book("A"));
    reader.captureTab.mockReturnValue({
      position: position("A", 450),
      skimming: true,
    });
    pick("Bibliothèque").click();
    await tabs.settled();
    await tabs.open(book("A"));
    expect(pick("Bibliothèque")).toBeTruthy();
    expect(pick("A").getAttribute("aria-current")).toBe("page");
    expect(reader.showTab).toHaveBeenLastCalledWith(book("A"), {
      position: position("A", 450),
      skimming: true,
    });
    expect(
      change.mock.calls.filter(([edit]) => edit.kind === "open"),
    ).toHaveLength(1);
  });

  it("keeps reading a remotely closed tab until the user switches", async () => {
    const { tabs, records, reader, pick, change } = fixture();
    await tabs.open(book("A"));
    records.set("B", {
      workId: "B",
      opening: "B",
      position: position("B", 650),
    });
    await tabs.refresh();
    records.delete("A");
    await tabs.refresh();
    expect(pick("A").getAttribute("aria-current")).toBe("page");
    expect(reader.showTab).toHaveBeenCalledOnce();
    reader.captureTab.mockReturnValue({ position: position("A", 230) });
    pick("A").focus();
    window.dispatchEvent(new Event("scroll"));
    pick("B").click();
    await tabs.settled();
    expect(pick("A")).toBeUndefined();
    expect(reader.showTab).toHaveBeenLastCalledWith(book("B"), {
      position: position("B", 650),
    });
    expect(change.mock.calls.map(([edit]) => [edit.workId, edit.kind])).toEqual(
      [
        ["A", "open"],
        ["B", "use"],
      ],
    );
    pick("Bibliothèque").click();
    await tabs.settled();
    expect(pick("Bibliothèque")).toBeTruthy();
  });

  it("does not reactivate a remotely closed tab by scrolling its consultation", async () => {
    const { tabs, contents, records, reader, pick, change } = fixture();
    await tabs.open(book("A"));
    records.set("B", { workId: "B", opening: "B" });
    records.delete("A");
    await tabs.refresh();
    reader.captureTab.mockReturnValue({ position: position("A", 230) });
    const consultation = document.createElement("section");
    consultation.setAttribute("data-reader-consultation", "");
    contents.append(consultation);
    consultation.dispatchEvent(
      new WheelEvent("wheel", { bubbles: true, deltaY: 100 }),
    );
    pick("B").click();
    await tabs.settled();
    expect(records.has("A")).toBe(false);
    expect(
      change.mock.calls.filter(([edit]) => edit.workId === "A"),
    ).toHaveLength(1);
  });

  it.each([
    [
      "keyboard",
      [new KeyboardEvent("keydown", { bubbles: true, key: "PageDown" })],
    ],
    [
      "touch",
      [
        new TouchEvent("touchstart", {
          bubbles: true,
          touches: [{ clientX: 100, clientY: 220 } as Touch],
        }),
        new TouchEvent("touchmove", {
          bubbles: true,
          touches: [{ clientX: 100, clientY: 170 } as Touch],
        }),
      ],
    ],
    ["wheel", [new WheelEvent("wheel", { bubbles: true, deltaY: 100 })]],
  ] as const)(
    "does not reactivate a remotely closed tab from the divider via %s",
    async (_input, events) => {
      const { tabs, contents, records, reader, pick } = fixture();
      await tabs.open(book("A"));
      records.set("B", { workId: "B", opening: "B" });
      records.delete("A");
      await tabs.refresh();
      reader.captureTab.mockReturnValue({ position: position("A", 230) });
      const divider = document.createElement("div");
      divider.setAttribute("role", "separator");
      contents.append(divider);
      for (const event of events) divider.dispatchEvent(event);
      pick("B").click();
      await tabs.settled();
      expect(records.has("A")).toBe(false);
    },
  );

  it("applies a remote position on the next activation without moving the open reader", async () => {
    const { tabs, records, reader, pick } = fixture();
    const theBook = book("A");
    const local = position("A", 125);
    const remote = position("A", 650);
    records.set("A", { workId: "A", opening: "first", position: local });
    await tabs.settled();
    reader.captureTab.mockReturnValue({ position: local });
    await tabs.open(theBook);
    records.set("A", { workId: "A", opening: "first", position: remote });
    await tabs.refresh();
    expect(reader.showTab).toHaveBeenCalledOnce();
    pick("Bibliothèque").click();
    await tabs.settled();
    expect(records.get("A")?.position).toEqual(remote);
    pick("A").click();
    await tabs.settled();
    expect(reader.showTab).toHaveBeenLastCalledWith(theBook, {
      position: remote,
    });
  });

  it("keeps open books when choosing another from the pinned library", async () => {
    const { tabs, reader, records, pick } = fixture();
    await tabs.open(book("A"));
    reader.captureTab.mockReturnValue({ position: position("A", 50) });
    await tabs.browse();
    expect(records.has("A")).toBe(true);
    expect(pick("Bibliothèque").getAttribute("aria-current")).toBe("page");
    pick("A").click();
    await tabs.settled();
    expect(reader.showTab).toHaveBeenLastCalledWith(book("A"), {
      position: position("A", 50),
    });
    await tabs.browse();
    await tabs.open(book("B"));
    expect([...records.keys()]).toEqual(["A", "B"]);
    expect(pick("A")).toBeTruthy();
    expect(pick("Bibliothèque").getAttribute("aria-current")).toBeNull();
  });

  it("restores the saved position when reloading an active reader", async () => {
    const theBook = book("A");
    const { tabs, reader, records } = fixture(theBook.key);
    records.set("A", {
      workId: "A",
      opening: "A",
      position: position("A", 125),
    });
    await tabs.settled();
    tabs.routeChanged(theBook.key);
    await tabs.settled();
    expect(reader.showTab).toHaveBeenLastCalledWith(theBook, {
      position: position("A", 125),
    });
  });

  it("does not reopen a remotely closed tab from its old browser history", async () => {
    const theBook = book("A");
    const { tabs, reader, records, pick } = fixture(theBook.key);
    await tabs.open(theBook);
    history.replaceState({ blactureTab: "A" }, "");
    records.delete("A");
    await tabs.refresh();
    tabs.routeChanged(theBook.key);
    await tabs.settled();
    expect(reader.showTabLibrary).toHaveBeenCalledOnce();
    expect(pick("A")).toBeUndefined();
    expect(records.size).toBe(0);
  });

  it("preserves another book's history marker during a scroll before its route is rendered", async () => {
    const { tabs } = fixture();
    await tabs.open(book("A"));
    history.replaceState(
      { blactureTab: "B" },
      "",
      readerHash({ book: book("B").key }),
    );
    window.dispatchEvent(new Event("scroll"));
    expect(history.state?.blactureTab).toBe("B");
  });

  it("flushes the current position even during continuous scrolling", async () => {
    const { tabs, reader, records } = fixture();
    await tabs.open(book("A"));
    vi.useFakeTimers();
    try {
      for (let i = 1; i < 5; i++) {
        reader.captureTab.mockReturnValue({ position: position("A", i * 50) });
        window.dispatchEvent(new Event("scroll"));
        await vi.advanceTimersByTimeAsync(800);
      }
      await tabs.settled();
      expect(records.get("A")?.position).toEqual(position("A", 200));
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the library selected when opening another book fails", async () => {
    const { tabs, reader, pick, change, report } = fixture();
    await tabs.open(book("A"));
    await tabs.browse();
    change.mockRejectedValueOnce(new Error("Stockage indisponible"));
    await tabs.open(book("B"));
    expect(report).toHaveBeenCalledOnce();
    expect(pick("Bibliothèque").getAttribute("aria-current")).toBe("page");
    expect(pick("B")).toBeUndefined();
    expect(reader.showTab).toHaveBeenCalledOnce();
  });

  it("blocks tab changes during an update and propagates a failed checkpoint", async () => {
    const { tabs, list, change, pick, reader } = fixture();
    await tabs.open(book("A"));
    reader.captureTab.mockReturnValue({ position: position("A", 100) });
    change.mockRejectedValueOnce(new Error("Stockage indisponible"));
    await expect(tabs.prepareUpdate()).rejects.toThrow("Stockage indisponible");
    expect(list.inert).toBe(false);
    const release = await tabs.prepareUpdate();
    expect(list.inert).toBe(true);
    await tabs.open(book("B"));
    expect(pick("B")).toBeUndefined();
    release();
    expect(list.inert).toBe(false);
  });

  it.each(["select", "scroll", "swipe"])(
    "resumes a remotely closed active tab after a deliberate %s",
    async (gesture) => {
      const { tabs, contents, records, reader, pick, change } = fixture();
      await tabs.open(book("A"));
      records.delete("A");
      await tabs.refresh();
      reader.captureTab.mockReturnValue({ position: position("A", 230) });
      if (gesture === "select") pick("A").click();
      else {
        window.dispatchEvent(new Event("scroll"));
        if (gesture === "scroll")
          contents.dispatchEvent(
            new WheelEvent("wheel", { bubbles: true, deltaY: 100 }),
          );
        else {
          contents.dispatchEvent(
            new TouchEvent("touchstart", {
              touches: [{ clientX: 100, clientY: 220 } as Touch],
            }),
          );
          contents.dispatchEvent(
            new TouchEvent("touchmove", {
              touches: [{ clientX: 102, clientY: 150 } as Touch],
            }),
          );
        }
        await tabs.browse();
      }
      await tabs.settled();
      expect(change).toHaveBeenLastCalledWith({
        kind: "use",
        workId: "A",
        opening: "A",
        at: expect.any(Number),
        position: position("A", 230),
      });
      expect(records.has("A")).toBe(true);
      expect(reader.showTab).toHaveBeenCalledOnce();
    },
  );
});
