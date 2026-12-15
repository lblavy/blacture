import { afterEach, expect, it, vi } from "vitest";
import type { Bookmark, BookmarkTarget } from "../src/domain/bookmarks";
import type { ReadingPosition } from "../src/domain/progress";
import { mountBookmarkPanel } from "../src/reader/bookmark-panel";
import type { Manifest } from "../src/storage";

const target: BookmarkTarget = {
  editionId: "one",
  sectionId: "spring",
  title: "Printemps",
  excerpt: "Une fleur pousse.",
  position: { fragmentId: "first", blockId: "flower" },
};

const autumn: Bookmark = {
  ...target,
  id: "autumn-mark",
  clock: 1,
  deviceId: "desktop",
  deleted: false,
  title: "Automne",
  excerpt: "Une feuille tombe.",
  sectionId: "autumn",
  position: { fragmentId: "second", blockId: "leaf" },
};

function fixture() {
  const manifest = {
    workId: "story",
    editionId: "one",
    sections: [
      {
        id: "spring",
        title: "Printemps",
        parentId: null,
        fragmentIds: ["first"],
      },
      {
        id: "autumn",
        title: "Automne",
        parentId: null,
        fragmentIds: ["second"],
      },
    ],
  } as Manifest;
  const book = { key: "key", manifest };
  const index = {
    sections: manifest.sections,
    fragments: {
      first: [{ id: "flower", weight: 1 }],
      second: [{ id: "leaf", weight: 1 }],
    },
  };
  document.body.innerHTML = `<details open><summary>Signets</summary><div>
    <button type="button" id="continue"></button><p id="status"></p>
    <div id="filters">
      <button data-bookmark-filter="all">Tous</button>
      <button data-bookmark-filter="bookmarks">Signets</button>
      <button data-bookmark-filter="highlights">Surlignages</button>
      <button data-bookmark-filter="review">À traiter</button>
    </div>
    <div id="scroll"><ul><li><button type="button" id="here"><span id="here-label"></span><span id="target"></span></button></li></ul></div></div></details>`;
  const controls = {
    panel: document.querySelector("details")!,
    resume: document.querySelector<HTMLButtonElement>("#continue")!,
    here: document.querySelector<HTMLButtonElement>("#here")!,
    hereLabel: document.querySelector<HTMLElement>("#here-label")!,
    target: document.querySelector<HTMLElement>("#target")!,
    status: document.querySelector<HTMLElement>("#status")!,
    list: document.querySelector("ul")!,
    filters: document.querySelector<HTMLElement>("#filters")!,
    scroll: document.querySelector<HTMLElement>("#scroll")!,
  };
  const spring: Bookmark = {
    ...target,
    id: "spring-mark",
    clock: 2,
    deviceId: "desktop",
    deleted: false,
  };
  const actions = {
    book: vi.fn(() => book),
    reading: vi.fn(async () => ({
      index,
      firstUnread: autumn.position as ReadingPosition | undefined,
      complete: false,
    })),
    current: vi.fn<() => BookmarkTarget | undefined>(() => target),
    jump: vi.fn(),
    changed: vi.fn(),
    openNote: vi.fn(),
  };
  const services = {
    read: vi.fn(async () => [autumn]),
    add: vi.fn(async () => [autumn, spring]),
    remove: vi.fn(async () => [autumn]),
    edit: vi.fn(async () => [autumn]),
  };
  return { controls, actions, services };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it("keeps editorial notes after earlier text in the same fragment", async () => {
  const { controls, actions, services } = fixture();
  const point: Bookmark = {
    ...target,
    id: "paragraph",
    clock: 1,
    deviceId: "desktop",
    deleted: false,
  };
  const position = { fragmentId: "first", blockId: "footnote" };
  const note: Bookmark = {
    ...point,
    id: "annotation",
    excerpt: "Note de fin.",
    position,
    selection: {
      start: { ...position, offset: 0 },
      end: { ...position, offset: 12 },
      quote: "Note de fin.",
    },
    highlighted: true,
  };
  services.read.mockResolvedValue([note, point]);
  const fragments = vi.fn(async () => [
    { id: "first", blockIds: ["flower", "footnote"] },
  ]);
  const panel = mountBookmarkPanel(controls, actions, {
    ...services,
    fragments,
  });
  try {
    await panel.refresh();
    expect(
      Array.from(controls.list.querySelectorAll(".bookmark-open")).map(
        (entry) => (entry as HTMLElement).dataset.bookmarkId,
      ),
    ).toEqual(["paragraph", "annotation"]);
    await panel.refresh();
    expect(fragments).toHaveBeenCalledOnce();
  } finally {
    panel.dispose();
  }
});

it("adds at the current passage and removes from the sorted list without navigating", async () => {
  const { controls, actions, services } = fixture();
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();

  expect(controls.hereLabel.textContent).toBe("Ajouter un signet ici");
  expect(controls.target.textContent).toBe("Printemps · Une fleur pousse.");
  controls.here.click();
  await panel.settled();
  expect(services.add).toHaveBeenCalledWith("story", target);
  expect(controls.here.hidden).toBe(true);
  expect(controls.hereLabel.textContent).toBe("Ajouter un signet ici");
  expect(
    [...controls.list.querySelectorAll("strong")].map((row) => row.textContent),
  ).toEqual(["Printemps", "Automne"]);
  const remove = controls.list.querySelector<HTMLButtonElement>(
    '[aria-label="Supprimer le signet : Printemps"]',
  )!;
  const open = controls.list.querySelector<HTMLButtonElement>(
    '[aria-label="Printemps"]',
  )!;
  expect(open.getAttribute("aria-current")).toBe("location");
  for (const control of [open, remove]) {
    const description = control.getAttribute("aria-describedby");
    expect(document.getElementById(description ?? "")?.textContent).toBe(
      "Une fleur pousse.",
    );
  }
  remove.focus();
  remove.click();
  await panel.settled();
  expect(services.remove).toHaveBeenCalledWith("story", "spring-mark");
  expect(document.activeElement).toBe(controls.here);
  expect(controls.here.hidden).toBe(false);
  expect(controls.hereLabel.textContent).toBe("Ajouter un signet ici");
  expect(actions.jump).not.toHaveBeenCalled();
  expect(actions.changed).toHaveBeenCalledTimes(2);
  panel.dispose();
});

it("updates the selected signet and add button on scroll and keeps the remaining row mounted", async () => {
  const { controls, actions, services } = fixture();
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();
  const bookmark =
    controls.list.querySelector<HTMLButtonElement>(".bookmark-open")!;
  expect(bookmark.hasAttribute("aria-current")).toBe(false);

  controls.here.focus();
  actions.current.mockReturnValue(autumn);
  window.dispatchEvent(new Event("scroll"));
  expect(bookmark.getAttribute("aria-current")).toBe("location");
  expect(document.activeElement).toBe(bookmark);
  expect(controls.here.hidden).toBe(true);

  actions.current.mockReturnValue(target);
  window.dispatchEvent(new Event("scroll"));
  expect(bookmark.hasAttribute("aria-current")).toBe(false);
  expect(controls.here.hidden).toBe(false);
  expect(controls.list.querySelector(".bookmark-open")).toBe(bookmark);
  expect(services.remove).not.toHaveBeenCalled();

  actions.current.mockReturnValue(undefined);
  window.dispatchEvent(new Event("resize"));
  expect(controls.here.hidden).toBe(true);
  panel.dispose();
});

it("closes the panel and jumps to the first unread position independently of personal marks", async () => {
  const { controls, actions, services } = fixture();
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();
  expect(controls.resume.textContent).toBe("Continuer ma lecture · Automne");
  controls.resume.click();
  expect(controls.panel.open).toBe(false);
  expect(actions.jump).toHaveBeenCalledWith("key", autumn.position);
  expect(services.remove).not.toHaveBeenCalled();
  panel.dispose();
});

it("keeps an unresolved personal bookmark removable when the work is finished", async () => {
  const { controls, actions, services } = fixture();
  const data = await actions.reading();
  actions.reading.mockResolvedValue({
    ...data,
    complete: true,
    firstUnread: undefined,
  });
  services.read.mockResolvedValue([
    { ...autumn, editionId: "old", position: { fragmentId: "lost" } },
  ]);
  services.remove.mockResolvedValue([]);
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();
  expect(controls.resume.hidden).toBe(true);
  expect(controls.status.textContent).toBe("Ouvrage terminé");
  expect(controls.list.textContent).toContain("Emplacement introuvable");
  expect(
    controls.list.querySelector<HTMLButtonElement>(".bookmark-open")?.disabled,
  ).toBe(true);
  controls.list.querySelector<HTMLButtonElement>(".bookmark-delete")?.click();
  await panel.settled();
  expect(services.remove).toHaveBeenCalledWith("story", "autumn-mark");
  expect(controls.list.querySelectorAll(".bookmark-open")).toHaveLength(0);
  panel.dispose();
});

it("waits for writes and rolls back UI actions when their local save fails", async () => {
  const { controls, actions, services } = fixture();
  let rejectWrite!: (reason: Error) => void;
  services.add.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectWrite = reject;
      }),
  );
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();
  controls.here.click();
  const drained = expect(panel.settled()).rejects.toThrow("Écriture échouée");
  await vi.waitFor(() => expect(services.add).toHaveBeenCalledOnce());
  rejectWrite(new Error("Écriture échouée"));
  await drained;
  expect(controls.status.textContent).toContain("Impossible d’enregistrer");
  expect(controls.hereLabel.textContent).toBe("Ajouter un signet ici");
  expect(controls.list.querySelectorAll(".bookmark-open")).toHaveLength(1);
  expect(actions.changed).not.toHaveBeenCalled();
  panel.dispose();
});

it("places the contextual add row in book order and filters annotations independently", async () => {
  const { controls, actions, services } = fixture();
  const marked = {
    ...autumn,
    selection: {
      start: { fragmentId: "second", blockId: "leaf", offset: 4 },
      end: { fragmentId: "second", blockId: "leaf", offset: 11 },
      quote: "feuille",
    },
    highlighted: true,
    toReview: true,
    note: "À relire.",
  };
  services.read.mockResolvedValue([marked]);
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();

  expect(controls.list.firstElementChild).toBe(controls.here.closest("li"));
  expect(controls.list.textContent).toContain("À relire.");
  const select = (filter: string) =>
    controls.filters.querySelector<HTMLButtonElement>(
      `[data-bookmark-filter="${filter}"]`,
    )!;
  select("bookmarks").click();
  expect(select("bookmarks").getAttribute("aria-pressed")).toBe("true");
  expect(controls.list.querySelector(".bookmark-open")).toBeNull();
  expect(controls.here.hidden).toBe(false);
  for (const filter of ["highlights", "review"]) {
    select(filter).click();
    expect(controls.list.textContent).toContain("Automne");
    expect(controls.here.hidden).toBe(true);
    expect(controls.resume.hidden).toBe(false);
  }
  panel.dispose();
});

it("opens the exact selected phrase and preserves the annotation while editing its properties", async () => {
  const { controls, actions, services } = fixture();
  const point = { fragmentId: "second", blockId: "leaf" };
  const selection = {
    start: { ...point, offset: 4 },
    end: { ...point, offset: 11 },
    quote: "feuille",
  };
  const marked = { ...autumn, selection, highlighted: true, toReview: true };
  services.read.mockResolvedValue([marked]);
  services.edit.mockResolvedValue([{ ...marked, toReview: false }]);
  actions.current.mockReturnValue(marked);
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();
  const action = (name: string) =>
    controls.list.querySelector<HTMLButtonElement>(
      `[data-bookmark-action="${name}"]`,
    )!;

  expect(action("open").getAttribute("aria-current")).toBe("location");
  expect(action("open").textContent).toContain("feuille");
  action("review").click();
  await panel.settled();
  expect(services.edit).toHaveBeenLastCalledWith("story", marked.id, {
    toReview: false,
  });
  action("note").click();
  expect(actions.openNote).toHaveBeenCalledWith({
    book: actions.book(),
    target: expect.objectContaining({ position: autumn.position, selection }),
    existing: expect.objectContaining({ id: marked.id }),
  });
  expect(controls.panel.open).toBe(false);
  expect(controls.list.querySelector("textarea")).toBeNull();
  controls.panel.open = true;
  await panel.refresh();
  action("open").click();
  expect(actions.jump).toHaveBeenCalledWith("key", autumn.position, selection);
  panel.dispose();
});

it("opens a requested mark and reveals it even when the previous filter hides it", async () => {
  const { controls, actions, services } = fixture();
  const secondMark = { ...autumn, ...target, id: "spring-mark" };
  services.read.mockResolvedValue([autumn, secondMark]);
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();
  controls.filters
    .querySelector<HTMLButtonElement>('[data-bookmark-filter="highlights"]')!
    .click();
  controls.panel.open = false;
  await panel.showMark(autumn.id);
  expect(controls.panel.open).toBe(true);
  expect(
    controls.filters
      .querySelector('[data-bookmark-filter="all"]')
      ?.getAttribute("aria-pressed"),
  ).toBe("true");
  const current = () =>
    controls.list.querySelector<HTMLElement>(".bookmark-open[aria-current]")
      ?.dataset.bookmarkId;
  expect(current()).toBe(autumn.id);
  await panel.showMark(secondMark.id);
  expect(current()).toBe(secondMark.id);
  panel.dispose();
});

it("centres the current location within the list only on the first successful load", async () => {
  const { controls, actions, services } = fixture();
  const row = controls.here.closest("li")!;
  vi.spyOn(row, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ y: 160, height: 20 }),
  );
  vi.spyOn(controls.scroll, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ y: 20, height: 100 }),
  );
  Object.defineProperty(controls.scroll, "clientHeight", { value: 100 });
  const panel = mountBookmarkPanel(controls, actions, services);

  await panel.refresh();
  expect(controls.scroll.scrollTop).toBe(100);
  controls.scroll.scrollTop = 265;
  await panel.refresh();
  expect(controls.scroll.scrollTop).toBe(265);
  panel.dispose();
});

it("creates a position bookmark when a different phrase is selected in an annotated block", async () => {
  const { controls, actions, services } = fixture();
  const point = { fragmentId: "first", blockId: "flower" };
  const selection = {
    start: { ...point, offset: 4 },
    end: { ...point, offset: 9 },
    quote: "fleur",
  };
  services.read.mockResolvedValue([
    { ...autumn, ...target, selection, highlighted: true },
  ]);
  actions.current.mockReturnValue({
    ...target,
    selection: {
      ...selection,
      start: { ...point, offset: 0 },
      quote: "Une fleur",
    },
  });
  const panel = mountBookmarkPanel(controls, actions, services);
  await panel.refresh();
  expect(
    controls.list.querySelector(".bookmark-open")?.hasAttribute("aria-current"),
  ).toBe(false);
  controls.here.click();
  await panel.settled();
  expect(services.add).toHaveBeenCalledWith("story", target);
  panel.dispose();
});
