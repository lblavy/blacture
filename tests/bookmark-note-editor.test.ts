import { afterEach, expect, it, vi } from "vitest";
import page from "../index.html?raw";
import type { Bookmark, BookmarkTarget } from "../src/domain/bookmarks";
import {
  mountBookmarkNoteEditor,
  type BookmarkNoteSource,
} from "../src/reader/bookmark-note-editor";
import type { Manifest, saveBookmarkAnnotation } from "../src/storage";

const flow = vi.hoisted(() => ({
  open: vi.fn(),
  clear: vi.fn(),
  dispose: vi.fn(),
  get: vi.fn(),
  recordPosition: vi.fn(),
  reflow: vi.fn(),
  includeFollowing: vi.fn(),
}));
vi.mock("../src/reader/reading-flow", () => ({
  createReadingFlow: () => flow,
}));

const book = {
  key: "key",
  manifest: {
    workId: "story",
    editionId: "one",
    sections: [{ fragmentIds: ["first", "second"] }],
  } as Manifest,
};
const target: BookmarkTarget = {
  editionId: "one",
  sectionId: "spring",
  title: "Printemps",
  excerpt: "Une fleur.",
  position: { fragmentId: "first", blockId: "flower" },
  selection: {
    start: { fragmentId: "first", blockId: "flower", offset: 0 },
    end: { fragmentId: "first", blockId: "flower", offset: 10 },
    quote: "Une fleur.",
  },
};
const mark: Bookmark = {
  ...target,
  id: "mark",
  clock: 1,
  deviceId: "device",
  deleted: false,
};
const fresh: BookmarkNoteSource = { book, target };
const existing: BookmarkNoteSource = {
  ...fresh,
  existing: { id: mark.id, note: "À relire." },
};

function fixture() {
  document.body.innerHTML = `<header><button id="opener">Note</button></header>
    <main><details id="outline"><summary>Sommaire</summary></details><div id="outline-divider"></div>
    <section hidden>
      <div id="panes"><div data-reader-scroll-pane>
        <p id="passage-status"></p><p id="excerpt"></p><article></article>
      </div><div id="divider" role="separator" tabindex="0"></div>
      <div><textarea></textarea><button id="done" aria-label="Terminé"></button><button id="close" aria-label="Fermer la note"></button><p id="status"></p><button id="discard" hidden>Quitter sans enregistrer</button></div></div>
    </section>
    </main>`;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    document.querySelector<T>(selector)!;
  const controls = {
    section: get("section"),
    header: get("header"),
    outline: get<HTMLDetailsElement>("#outline"),
    outlineDivider: get("#outline-divider"),
    panes: get("#panes"),
    passage: get("article"),
    divider: get("#divider"),
    input: get<HTMLTextAreaElement>("textarea"),
    done: get<HTMLButtonElement>("#done"),
    closeButton: get<HTMLButtonElement>("#close"),
    discard: get<HTMLButtonElement>("#discard"),
    status: get("#status"),
    passageStatus: get("#passage-status"),
    excerpt: get("#excerpt"),
  };
  vi.spyOn(get("main"), "getBoundingClientRect").mockReturnValue(
    new DOMRect(8, 63, 344, 700),
  );
  vi.spyOn(controls.header, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 360, 63),
  );
  const services = {
    save: vi.fn<typeof saveBookmarkAnnotation>(
      async (_key, _target, { note }) => [
        { ...mark, ...(note !== undefined && { note }) },
      ],
    ),
    edit: vi.fn(async () => [mark]),
  };
  flow.open.mockImplementation(async () => {
    const fragment = document.createElement("div");
    fragment.dataset.readerFragment = "first";
    fragment.innerHTML = '<p data-block-id="flower">Une fleur.</p>';
    controls.passage.append(fragment);
    return fragment;
  });
  const changed = vi.fn();
  const openChanged = vi.fn();
  const editor = mountBookmarkNoteEditor(
    controls,
    { changed, openChanged },
    services,
  );
  const type = (value: string) => {
    controls.input.value = value;
    controls.input.dispatchEvent(new Event("input"));
  };
  return {
    ...controls,
    editor,
    services,
    changed,
    openChanged,
    type,
    opener: get("#opener"),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  document.body.replaceChildren();
});

it("places the note split in the reader with an accessible icon at the end of the field", () => {
  const document = new DOMParser().parseFromString(page, "text/html");
  const section = document.querySelector(
    "#reader-layout > section#reader-note-editor[hidden]",
  );
  expect(section).not.toBeNull();
  const done = section?.querySelector(
    ".bookmark-note-fields #reader-note-done",
  );
  expect(done?.getAttribute("aria-label")).toBe("Terminé");
  expect(done?.textContent?.trim()).toBe("");
  expect(done?.querySelector("svg")).not.toBeNull();
});

it("opens a new note with its passage and adds no bookmark when left empty", async () => {
  const { editor, input, section, opener, passage, services, openChanged } =
    fixture();
  opener.focus();
  editor.open(fresh);
  expect(section.hidden).toBe(false);
  expect(openChanged).toHaveBeenLastCalledWith(true);
  expect(document.activeElement).toBe(input);
  expect(input.maxLength).toBe(500);
  await Promise.resolve();
  expect(passage.textContent).toBe("Une fleur.");
  await editor.close();
  expect(section.hidden).toBe(true);
  expect(openChanged).toHaveBeenLastCalledWith(false);
  expect(document.activeElement).toBe(opener);
  expect(services.save).not.toHaveBeenCalled();
  expect(services.edit).not.toHaveBeenCalled();
  editor.dispose();
});

it("keeps the active draft stable while its first write is pending, then edits the saved bookmark", async () => {
  const { editor, section, input, type, services } = fixture();
  let release!: () => void;
  services.save.mockImplementationOnce(
    async () =>
      new Promise((resolve) => {
        release = () => resolve([{ ...mark, note: "Première note." }]);
      }),
  );
  editor.open(fresh);
  type("Première note.");
  const save = editor.settled();
  type("Dernière note.");
  const finish = editor.close();
  expect(section.hidden).toBe(false);
  expect(input.value).toBe("Dernière note.");
  release();
  await Promise.all([save, finish]);
  expect(section.hidden).toBe(true);
  expect(services.save).toHaveBeenCalledOnce();
  expect(services.edit).toHaveBeenCalledExactlyOnceWith("story", mark.id, {
    note: "Dernière note.",
  });
  editor.dispose();
});

it("never silently recreates a bookmark removed after its first automatic note save", async () => {
  const { editor, section, input, type, services } = fixture();
  editor.open(fresh);
  type("Première note.");
  await editor.settled();
  services.edit.mockResolvedValueOnce([]);
  type("Après suppression distante.");
  await expect(editor.settled()).rejects.toThrow("supprimé");
  expect(section.hidden).toBe(false);
  expect(input.value).toBe("Après suppression distante.");
  expect(services.save).toHaveBeenCalledOnce();
  expect(services.edit).toHaveBeenCalledExactlyOnceWith("story", mark.id, {
    note: "Après suppression distante.",
  });
  type("Première note.");
  await editor.close();
  expect(section.hidden).toBe(true);
  expect(services.edit).toHaveBeenCalledOnce();
  editor.dispose();
});

it("preserves the original work's draft if another work is requested during an error", async () => {
  const { editor, input, type, services } = fixture();
  services.edit.mockRejectedValueOnce(new Error("Plein"));
  const copy = {
    ...existing,
    book: { key: "copy", manifest: { ...book.manifest, workId: "copy" } },
  };
  editor.open(existing);
  type("Brouillon de l’original");
  await expect(editor.settled()).rejects.toThrow("Plein");
  editor.open(copy);
  expect(input.value).toBe("Brouillon de l’original");
  await editor.close();
  editor.open(copy);
  expect(input.value).toBe("À relire.");
  type("Note pour la copie");
  await editor.close();
  expect(services.edit).toHaveBeenLastCalledWith("copy", mark.id, {
    note: "Note pour la copie",
  });
  editor.dispose();
});

it.each(["blur", "pagehide", "visibilitychange"])(
  "starts saving the note immediately on %s and keeps the editor controls",
  async (event) => {
    vi.useFakeTimers();
    const { editor, done, input, type, services } = fixture();
    editor.open(existing);
    type("Brouillon de fin de session");
    const visibility = vi
      .spyOn(document, "hidden", "get")
      .mockReturnValue(true);
    const source = {
      blur: input,
      pagehide: window,
      visibilitychange: document,
    }[event]!;
    source.dispatchEvent(new Event(event));
    visibility.mockRestore();
    await Promise.resolve();
    expect(services.edit).toHaveBeenLastCalledWith("story", mark.id, {
      note: "Brouillon de fin de session",
    });
    await editor.settled();
    expect(document.querySelector("#done")).toBe(done);
    editor.dispose();
  },
);

it("fits beside the open wide outline and expands again when it closes", () => {
  const { editor, section, outline, outlineDivider } = fixture();
  vi.spyOn(outlineDivider, "getBoundingClientRect").mockReturnValue(
    new DOMRect(166, 63, 8, 700),
  );
  outline.open = true;
  editor.open(fresh);
  expect(section.style.getPropertyValue("--note-viewport-left")).toBe("174px");
  expect(section.style.getPropertyValue("--note-viewport-width")).toBe("178px");
  outline.open = false;
  outline.dispatchEvent(new Event("toggle"));
  expect(section.style.getPropertyValue("--note-viewport-left")).toBe("8px");
  expect(section.style.getPropertyValue("--note-viewport-width")).toBe("344px");
});

it("saves the latest text when the note is closed with the cross", async () => {
  const { editor, section, closeButton, type, services } = fixture();
  editor.open(fresh);
  type("Terminer depuis la croix.");
  closeButton.click();
  await vi.waitFor(() => expect(section.hidden).toBe(true));
  expect(services.save).toHaveBeenCalledWith(book.key, target, {
    note: "Terminer depuis la croix.",
  });
});

it("fits the available visual viewport before and after the keyboard appears", () => {
  const viewport = Object.assign(new EventTarget(), {
    offsetTop: 0,
    offsetLeft: 0,
    width: 360,
    height: 740,
  });
  vi.stubGlobal("visualViewport", viewport);
  const { editor, section, divider } = fixture();
  editor.open(fresh);
  expect(section.style.getPropertyValue("--note-viewport-width")).toBe("344px");
  expect(section.style.getPropertyValue("--note-viewport-left")).toBe("8px");
  expect(section.style.getPropertyValue("--note-viewport-top")).toBe("63px");
  expect(section.style.getPropertyValue("--note-viewport-height")).toBe(
    "677px",
  );
  viewport.height = 310;
  viewport.offsetTop = 90;
  viewport.dispatchEvent(new Event("resize"));
  expect(section.style.getPropertyValue("--note-viewport-height")).toBe(
    "310px",
  );
  expect(section.style.getPropertyValue("--note-viewport-top")).toBe("90px");
  expect(divider.getAttribute("aria-orientation")).toBe("horizontal");
  editor.dispose();
});

it("keeps the note field focused while dragging the separator", () => {
  const { editor, divider, input, panes } = fixture();
  vi.spyOn(panes, "clientHeight", "get").mockReturnValue(260);
  Object.defineProperties(divider, {
    setPointerCapture: { value: vi.fn() },
    hasPointerCapture: { value: () => false },
  });
  editor.open(fresh);
  expect(document.activeElement).toBe(input);
  const event = new PointerEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
  });
  divider.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(input);
  editor.dispose();
});

it("prefills an existing note without focusing the field and flushes the latest edit", async () => {
  vi.useFakeTimers();
  const { editor, input, done, type, services, changed } = fixture();
  editor.open(existing);
  expect(input.value).toBe("À relire.");
  expect(document.activeElement).toBe(done);
  type("Première note");
  await vi.advanceTimersByTimeAsync(450);
  expect(services.edit).toHaveBeenLastCalledWith("story", mark.id, {
    note: "Première note",
  });
  type("Après relecture");
  await editor.close();
  expect(services.edit).toHaveBeenLastCalledWith("story", mark.id, {
    note: "Après relecture",
  });
  expect(changed).toHaveBeenCalledTimes(2);
  editor.dispose();
});

it("retains the text on a failed write and retries without closing the editor prematurely", async () => {
  const { editor, section, input, type, status, services } = fixture();
  services.save.mockRejectedValueOnce(new Error("Plein"));
  editor.open(fresh);
  type("À retenir.");
  await expect(editor.settled()).rejects.toThrow("Plein");
  expect(status.hasAttribute("data-error")).toBe(true);
  expect(section.hidden).toBe(false);
  expect(input.value).toBe("À retenir.");
  await editor.close();
  expect(section.hidden).toBe(true);
  expect(services.save).toHaveBeenLastCalledWith("key", target, {
    note: "À retenir.",
  });
  expect(services.save).toHaveBeenCalledTimes(2);
  editor.dispose();
});

it("offers an explicit way out of a permanent save failure", async () => {
  const { editor, section, input, discard, type, services } = fixture();
  services.edit.mockRejectedValue(new Error("Plein"));
  editor.open(existing);
  expect(discard.hidden).toBe(true);
  type("Un brouillon non enregistré.");
  await editor.close();
  expect(section.hidden).toBe(false);
  expect(discard.hidden).toBe(false);
  expect(input.value).toBe("Un brouillon non enregistré.");
  discard.click();
  expect(section.hidden).toBe(true);
  await expect(editor.settled()).resolves.toBeUndefined();
  expect(services.edit).toHaveBeenCalledOnce();
  editor.dispose();
});

it("shares the navigation result when two actions try to leave the editor", async () => {
  const { editor, input, type, services } = fixture();
  services.edit.mockRejectedValue(new Error("Plein"));
  editor.open(existing);
  type("Un brouillon non enregistré.");
  const first = editor.close();
  const second = editor.close();
  expect(await Promise.all([first, second])).toEqual([false, false]);
  expect(input.value).toBe("Un brouillon non enregistré.");
  expect(services.edit).toHaveBeenCalledOnce();
  services.edit.mockResolvedValue([mark]);
  await expect(editor.close()).resolves.toBe(true);
  await expect(editor.close()).resolves.toBe(true);
  editor.dispose();
});

it("leaves focus on the next tab when closing before navigation", async () => {
  const { editor, header, opener, type, services } = fixture();
  opener.focus();
  editor.open(existing);
  type("Dernière note.");
  const next = document.createElement("button");
  header.append(next);
  next.focus();
  await expect(editor.close(false)).resolves.toBe(true);
  expect(document.activeElement).toBe(next);
  expect(services.edit).toHaveBeenLastCalledWith("story", mark.id, {
    note: "Dernière note.",
  });
  editor.dispose();
});

it("keeps the next tab focused if navigation joins a write already started by Done", async () => {
  const { editor, header, opener, type, services } = fixture();
  let release!: () => void;
  services.edit.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve([mark]);
      }),
  );
  opener.focus();
  editor.open(existing);
  type("Dernière note.");
  const finishing = editor.close();
  const next = document.createElement("button");
  header.append(next);
  next.focus();
  const navigating = editor.close(false);
  release();
  expect(await Promise.all([finishing, navigating])).toEqual([true, true]);
  expect(document.activeElement).toBe(next);
  editor.dispose();
});

it("saves on Escape outside IME composition", async () => {
  const { editor, input, opener, type, services } = fixture();
  opener.focus();
  editor.open(existing);
  type("Dernière note.");
  const escape = (isComposing: boolean) =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
        isComposing,
      }),
    );
  expect(escape(true)).toBe(true);
  expect(editor.isOpen()).toBe(true);
  expect(services.edit).not.toHaveBeenCalled();
  expect(escape(false)).toBe(false);
  await vi.waitFor(() => expect(editor.isOpen()).toBe(false));
  expect(document.activeElement).toBe(opener);
  expect(services.edit).toHaveBeenLastCalledWith("story", mark.id, {
    note: "Dernière note.",
  });
  editor.dispose();
});
