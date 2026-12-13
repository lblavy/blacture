import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadFragmentView } from "../src/fragment-preview";
import { createReadingFlow } from "../src/reader/reading-flow";

vi.mock(import("../src/fragment-preview"), async (importOriginal) => ({
  ...(await importOriginal()),
  loadFragmentView: vi.fn(),
}));

const content = new Map<string, string>();
const heights = new Map<string, number>();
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
    let top =
      (parseFloat(container.style.getPropertyValue("--reader-flow-before")) ||
        0) - offset;
    for (const previous of container.children) {
      if (previous === element) break;
      top +=
        heights.get(previous.getAttribute("data-reader-fragment")!) ?? height;
    }
    return new DOMRect(0, top, 400, heights.get(id) ?? height);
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
  heights.clear();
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

it("charge les voisins selon le défilement et la hauteur du volet, indépendamment de la fenêtre", async () => {
  const pane = document.createElement("div");
  pane.setAttribute("data-reader-scroll-pane", "");
  const other = document.createElement("div");
  pane.append(container);
  document.body.append(pane, other);
  vi.stubGlobal("innerHeight", 900);
  vi.spyOn(pane, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 400, 650),
  );
  const height = vi.spyOn(pane, "clientHeight", "get").mockReturnValue(320);
  vi.spyOn(pane, "clientWidth", "get").mockReturnValue(400);
  const onVisible = vi.fn();
  const flow = createReadingFlow(container, toolbar, onVisible);
  try {
    await flow.open("livre", "A", ids, setReferences);
    expect(rendered()).toEqual(["A"]);
    offset = pane.scrollTop = 55;
    other.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    await new Promise<void>((complete) =>
      requestAnimationFrame(() => complete()),
    );
    expect(onVisible).not.toHaveBeenCalled();

    pane.dispatchEvent(new Event("scroll"));
    await vi.waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("A"));
    expect(rendered()).toEqual(["A"]);
    height.mockReturnValue(650);
    flow.reflow();
    await vi.waitFor(() => expect(rendered()).toEqual(["A", "B"]));
    expect(window.scrollBy).not.toHaveBeenCalled();
  } finally {
    flow.dispose();
    pane.remove();
    other.remove();
  }
});

it("complète une lecture trop courte pour défiler sans charger tout l’ouvrage", async () => {
  vi.stubGlobal("innerHeight", 1500);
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

it("précharge la rubrique suivante quand une courte notice tient dans la zone de lecture", async () => {
  heights.set("A", 180);
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(
    400,
  );
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(
    520,
  );
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    await flow.open("livre", "A", ids, setReferences);
    expect(rendered()).toEqual(["A", "B"]);
    expect(lookup).toHaveBeenCalledTimes(2);
  } finally {
    flow.dispose();
  }
});

it("charge la rubrique précédente sur une molette bloquée en haut sans déplacer le texte lu", async () => {
  document.body.append(container);
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    const passage = await flow.open("livre", "C", ids, setReferences);
    container.dispatchEvent(
      new WheelEvent("wheel", { deltaY: -120, bubbles: true }),
    );
    await vi.waitFor(() => expect(rendered()).toEqual(["B", "C"]));
    expect(passage?.getBoundingClientRect().top).toBe(0);
  } finally {
    flow.dispose();
    container.remove();
  }
});

it("stabilise les dimensions d’une image avant de monter un passage au-dessus du texte lu", async () => {
  document.body.append(container);
  content.set("B", '<img alt="Pont" src="blob:pont">');
  let finish = () => {};
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const decode = vi.fn(() => ready);
  lookup.mockImplementation(async (_, id) => {
    const view = mockView(id);
    const image = view.element.querySelector("img");
    if (image) image.decode = decode;
    return view;
  });
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    const passage = await flow.open("livre", "C", ids, setReferences);
    container.dispatchEvent(
      new WheelEvent("wheel", { deltaY: -120, bubbles: true }),
    );
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
    expect(rendered()).toEqual(["C"]);
    heights.set("B", 900);
    finish();
    await vi.waitFor(() => expect(rendered()).toEqual(["B", "C"]));
    expect(passage?.getBoundingClientRect().top).toBe(0);
  } finally {
    finish();
    flow.dispose();
    container.remove();
  }
});

it("utilise le geste tactile pour repartir d’un bord sans événement de défilement", async () => {
  document.body.append(container);
  const flow = createReadingFlow(container, toolbar, () => {});
  function touch(type: string, y: number) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: [{ clientY: y }] });
    container.dispatchEvent(event);
  }
  try {
    const passage = await flow.open("livre", "C", ids, setReferences);
    touch("touchstart", 45);
    touch("touchmove", 48);
    touch("touchmove", 90);
    await vi.waitFor(() => expect(rendered()).toEqual(["B", "C"]));
    expect(passage?.getBoundingClientRect().top).toBe(0);
  } finally {
    flow.dispose();
    container.remove();
  }
});

it("garde la fenêtre bornée quand plusieurs rubriques courtes tiennent toutes dans l’écran", async () => {
  for (const id of ids) heights.set(id, 50);
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    await flow.open("livre", "A", ids, setReferences);
    expect(rendered()).toEqual(["A", "B", "C", "D", "E"]);
    expect(
      parseFloat(container.style.getPropertyValue("--reader-flow-after")),
    ).toBeGreaterThan(50);
    scroll(55);
    await vi.waitFor(() =>
      expect(rendered()).toEqual(["B", "C", "D", "E", "F"]),
    );
    expect(flow.get("B")?.getBoundingClientRect().top).toBe(-5);
  } finally {
    flow.dispose();
  }
});

it("garde une place pour remonter quand la fin du livre tient dans l’écran", async () => {
  for (const id of ids) heights.set(id, 50);
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    await flow.open("livre", "C", ids, setReferences);
    expect(rendered()).toEqual(["C", "D", "E", "F", "G"]);
    const runway = parseFloat(
      container.style.getPropertyValue("--reader-flow-before"),
    );
    expect(runway).toBeGreaterThan(50);
    scroll(0);
    await vi.waitFor(() =>
      expect(rendered()).toEqual(["B", "C", "D", "E", "F"]),
    );
    expect(flow.get("C")?.getBoundingClientRect().top).toBe(runway);
  } finally {
    flow.dispose();
  }
});

it("recalcule la réserve de défilement si les rubriques rétrécissent sans resize de la fenêtre", async () => {
  document.body.append(container);
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    await flow.open("livre", "A", ids, setReferences);
    for (let index = 1; index < 5; index++) {
      scroll(index * height - 460);
      await vi.waitFor(() => expect(flow.get(ids[index]!)).toBeDefined());
    }
    expect(container.style.getPropertyValue("--reader-flow-after")).toBe("0px");
    for (const id of ids) heights.set(id, 50);
    offset = 0;
    flow.recordPosition();
    container.dispatchEvent(
      new WheelEvent("wheel", { deltaY: 120, bubbles: true }),
    );
    await vi.waitFor(() =>
      expect(
        parseFloat(container.style.getPropertyValue("--reader-flow-after")),
      ).toBeGreaterThan(50),
    );
    expect(rendered()).toEqual(["A", "B", "C", "D", "E"]);
  } finally {
    flow.dispose();
    container.remove();
  }
});

it("repère la rubrique traversée quand la précédente reste visible en haut", async () => {
  const active = vi.fn();
  const flow = createReadingFlow(container, toolbar, active);
  try {
    await flow.open("livre", "A", ids, setReferences);
    scroll(155);
    await vi.waitFor(() => expect(rendered()).toEqual(["A", "B"]));
    scroll(565);
    await vi.waitFor(() => expect(active).toHaveBeenLastCalledWith("B"));
  } finally {
    flow.dispose();
  }
});

it("repère la rubrique suivante quand la ligne de lecture tombe dans la marge qui la précède", async () => {
  heights.set("A", 150);
  const active = vi.fn();
  const flow = createReadingFlow(container, toolbar, active);
  try {
    await flow.open("livre", "A", ids, setReferences);
    vi.mocked(flow.get("A")!.getBoundingClientRect).mockReturnValue(
      new DOMRect(0, -40, 400, 205),
    );
    vi.mocked(flow.get("B")!.getBoundingClientRect).mockReturnValue(
      new DOMRect(0, 210, 400, 130),
    );
    scroll(20);
    await vi.waitFor(() => expect(active).toHaveBeenLastCalledWith("B"));
  } finally {
    flow.dispose();
  }
});

it("conserve la rubrique centrée même après un pixel de défilement lorsque la précédente couvre le haut de lecture", async () => {
  heights.set("A", 150);
  const active = vi.fn();
  const flow = createReadingFlow(container, toolbar, active);
  try {
    await flow.open("livre", "A", ids, setReferences);
    await flow.open("livre", "B", ids, setReferences);
    flow.recordPosition("B");
    vi.mocked(flow.get("A")!.getBoundingClientRect).mockReturnValue(
      new DOMRect(0, 20, 400, 140),
    );
    vi.mocked(flow.get("B")!.getBoundingClientRect).mockReturnValue(
      new DOMRect(0, 160, 400, 95),
    );
    scroll(1);
    await vi.waitFor(() => expect(flow.hasExplicitPosition()).toBe(false));
    expect(active).not.toHaveBeenCalled();
  } finally {
    flow.dispose();
  }
});

it("republie une rubrique après une navigation explicite vers une autre vue déjà montée", async () => {
  const active = vi.fn();
  const flow = createReadingFlow(container, toolbar, active);
  try {
    await flow.open("livre", "A", ids, setReferences);
    scroll(145);
    await vi.waitFor(() => expect(rendered()).toEqual(["A", "B"]));
    expect(active).toHaveBeenLastCalledWith("A");
    await flow.open("livre", "B", ids, setReferences);
    offset = 600;
    flow.recordPosition("B");
    expect(flow.hasExplicitPosition()).toBe(true);
    active.mockClear();
    scroll(400);
    await vi.waitFor(() => expect(active).toHaveBeenCalledWith("A"));
    expect(flow.hasExplicitPosition()).toBe(false);
  } finally {
    flow.dispose();
  }
});

it("traite une inversion de direction pendant la lecture du premier voisin", async () => {
  const trailing = mockView("D");
  let release = () => {};
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  lookup.mockImplementation(async (_, id) => {
    if (id !== "D") return mockView(id);
    await paused;
    return trailing;
  });
  let runFrame: FrameRequestCallback = () => {};
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    runFrame = callback;
    return 1;
  });
  const flow = createReadingFlow(container, toolbar, () => {});
  try {
    await flow.open("livre", "C", ids, setReferences);
    scroll(145);
    runFrame(0);
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    scroll(10);
    runFrame(0);
    release();
    await vi.waitFor(() => expect(rendered()).toEqual(["B", "C"]));
    expect(trailing.dispose).toHaveBeenCalledOnce();
  } finally {
    release();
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
