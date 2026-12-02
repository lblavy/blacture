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
    <button type="button" id="here"><span id="here-label"></span><span id="target"></span></button><ul></ul></div></details>`;
  const controls = {
    panel: document.querySelector("details")!,
    resume: document.querySelector<HTMLButtonElement>("#continue")!,
    here: document.querySelector<HTMLButtonElement>("#here")!,
    hereLabel: document.querySelector<HTMLElement>("#here-label")!,
    target: document.querySelector<HTMLElement>("#target")!,
    status: document.querySelector<HTMLElement>("#status")!,
    list: document.querySelector("ul")!,
  };
  const spring: Bookmark = {
    ...target,
    id: "spring-mark",
    clock: 2,
    deviceId: "desktop",
    deleted: false,
  };
  const actions = {
    book: () => book,
    reading: vi.fn(async () => ({
      index,
      firstUnread: autumn.position as ReadingPosition | undefined,
      complete: false,
    })),
    current: vi.fn<() => BookmarkTarget | undefined>(() => target),
    jump: vi.fn(),
    changed: vi.fn(),
  };
  const services = {
    read: vi.fn(async () => [autumn]),
    add: vi.fn(async () => [autumn, spring]),
    remove: vi.fn(async () => [autumn]),
  };
  return { controls, actions, services };
}

afterEach(() => {
  document.body.replaceChildren();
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
    [...controls.list.children].map(
      (row) => row.querySelector("strong")?.textContent,
    ),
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
  expect(controls.list.children).toHaveLength(0);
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
  expect(controls.list.children).toHaveLength(1);
  expect(actions.changed).not.toHaveBeenCalled();
  panel.dispose();
});
