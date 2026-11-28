import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadFragmentView } from "../src/fragment-preview";
import { createReadingFlow } from "../src/reader/reading-flow";

vi.mock("../src/fragment-preview", () => ({ loadFragmentView: vi.fn() }));

const content = new Map<string, string>();
const height = 600;
let container: HTMLElement;
let toolbar: HTMLElement;
let offset = 0;
const lookup = vi.mocked(loadFragmentView);

function mockView(id: string) {
  const element = document.createElement("div");
  element.dataset.readerFragment = id;
  element.innerHTML = content.get(id) ?? `<p>${id}</p>`;
  vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => {
    const index = Array.from(container.children).indexOf(element);
    return new DOMRect(0, height * index - offset, 400, height);
  });
  return { element, dispose: vi.fn(() => element.remove()) };
}

function scroll(position: number) {
  offset = position;
  window.dispatchEvent(new Event("scroll"));
}

beforeEach(() => {
  offset = 0;
  container = document.createElement("article");
  toolbar = document.createElement("header");
  content.clear();
  lookup.mockReset();
  lookup.mockImplementation(async (_, id) => mockView(id));
  vi.stubGlobal("innerHeight", 400);
  vi.stubGlobal(
    "scrollBy",
    vi.fn(({ top }: ScrollToOptions) => {
      offset += top ?? 0;
    }),
  );
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => offset);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ids = ["A", "B", "C", "D", "E", "F", "G"];
const setReferences = () => {};

function rendered() {
  return Array.from(container.children, (element) =>
    element.getAttribute("data-reader-fragment"),
  );
}

it("joint un titre isolé au passage suivant sans recharger les vues montées", async () => {
  content.set("A", "<h1>Le belvédère</h1>");
  const onVisible = vi.fn();
  const flow = createReadingFlow(container, toolbar, onVisible);
  try {
    const first = await flow.open("livre", "A", ids, setReferences);
    expect(rendered()).toEqual(["A", "B"]);
    expect(flow.get("A")).toBe(first);
    expect(await flow.open("livre", "B", ids, setReferences)).toBe(
      flow.get("B"),
    );
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(onVisible).not.toHaveBeenCalled();
  } finally {
    flow.dispose();
  }
});

it("accompagne une ouverture héritée masquée de son contenu en vue étroite", async () => {
  content.set("A", '<p data-block-id="opening" hidden>::: {.front-matter}</p>');
  lookup.mockImplementation(async (_, id) => {
    const view = mockView(id);
    if (id === "A") view.element.dataset.legacyOpening = "true";
    return view;
  });
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    await flow.open("livre", "A", ids, setReferences);
    expect(rendered()).toEqual(["A", "B"]);
    expect(lookup.mock.calls.map((call) => call[4])).toEqual([
      { kind: "opening", siblingId: "B" },
      { kind: "closing", siblingId: "A" },
    ]);
  } finally {
    flow.dispose();
  }
});

it("charge la prose seule puis lit le voisin au bord et signale le passage visible", async () => {
  const onVisible = vi.fn();
  const flow = createReadingFlow(container, toolbar, onVisible);
  try {
    await flow.open("livre", "A", ids, setReferences);
    expect(rendered()).toEqual(["A"]);
    scroll(20);
    await vi.waitFor(() => expect(onVisible).toHaveBeenCalledWith("A"));
    expect(lookup).toHaveBeenCalledOnce();
    scroll(140);
    await vi.waitFor(() => expect(rendered()).toEqual(["A", "B"]));
    scroll(650);
    await vi.waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("B"));
  } finally {
    flow.dispose();
  }
});

it("complète une lecture trop courte pour défiler sans charger tout l’ouvrage", async () => {
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(
    1500,
  );
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(
    () => Math.max(1500, container.children.length * height),
  );
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    await flow.open("livre", "A", ids, setReferences);
    expect(rendered()).toEqual(["A", "B", "C"]);
  } finally {
    flow.dispose();
  }
});

it("garde le passage explicitement ciblé quand le précédent reste visible en haut", async () => {
  document.body.append(container);
  content.set("A", "<h1>Titre</h1>");
  content.set("B", '<p><a href="#" tabindex="-1">Passage ciblé</a></p>');
  const active = vi.fn();
  const flow = createReadingFlow(container, toolbar, active);
  try {
    await flow.open("livre", "A", ids, setReferences);
    const target = flow.get("B")!.querySelector<HTMLAnchorElement>("a")!;
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 65, 150, 25),
    );
    target.focus();
    scroll(560);
    await vi.waitFor(() => expect(active).toHaveBeenLastCalledWith("B"));
  } finally {
    flow.dispose();
    container.remove();
  }
});

it("conserve le repère visuel à l’ajout au-dessus et lorsque la fenêtre dépasse cinq vues", async () => {
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    offset = 20;
    const third = await flow.open("livre", "C", ids, setReferences);
    scroll(10);
    await vi.waitFor(() => expect(rendered()).toEqual(["B", "C"]));
    expect(third?.getBoundingClientRect().top).toBe(-10);
    expect(window.scrollBy).toHaveBeenLastCalledWith({
      top: 600,
      behavior: "instant",
    });

    offset = 0;
    await flow.open("livre", "A", ids, setReferences);
    for (let index = 1; index <= 5; index++) {
      scroll(index * height - 460);
      await vi.waitFor(() => expect(flow.get(ids[index]!)).toBeDefined());
    }
    expect(rendered()).toEqual(["B", "C", "D", "E", "F"]);
    expect(window.scrollBy).toHaveBeenLastCalledWith({
      top: -600,
      behavior: "instant",
    });
  } finally {
    flow.dispose();
  }
});

it("dispose une vue livrée après qu’une ouverture plus récente a remplacé son livre", async () => {
  type View = Awaited<ReturnType<typeof loadFragmentView>>;
  let giveOldView: (value: View) => void = () => {};
  lookup.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        giveOldView = resolve;
      }),
  );
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    const opening = flow.open("livre ancien", "A", ids, setReferences);
    const oldSignal = lookup.mock.calls[0]?.[2];
    const current = await flow.open("livre récent", "C", ids, setReferences);
    const stale = mockView("A");
    giveOldView(stale);
    expect(await opening).toBeUndefined();
    expect(oldSignal?.aborted).toBe(true);
    expect(stale.dispose).toHaveBeenCalledOnce();
    expect(container.firstElementChild).toBe(current);
  } finally {
    flow.dispose();
  }
});
