import { afterEach, expect, it, vi } from "vitest";
import { mountReaderSplit } from "../src/reader/split-pane";

const widthPreference = "blacture.reader-outline-width";
let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

function mount(width = 1000) {
  document.body.innerHTML = `
    <header id="site"><div id="toolbar"></div></header>
    <section id="reader">
      <div id="layout"><div id="handle" tabindex="0" role="separator"></div></div>
    </section>`;
  const get = (id: string) => document.getElementById(id)!;
  const toolbar = get("toolbar");
  const layout = get("layout");
  const handle = get("handle");
  const siteHeader = get("site");
  vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 5, 600, 44),
  );
  const rect = vi
    .spyOn(siteHeader, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 0, 1000, 95));
  Object.defineProperty(layout, "clientWidth", { get: () => width });
  const capture = vi.fn<(id: number) => void>();
  const release = vi.fn<(id: number) => void>();
  handle.setPointerCapture = capture;
  handle.hasPointerCapture = () => true;
  handle.releasePointerCapture = release;
  let frame: FrameRequestCallback | undefined;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((next) => {
    frame = next;
    return 1;
  });
  let observerCallback: () => void = () => {};
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observerCallback = callback;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  const viewport = document.body;
  dispose = mountReaderSplit({ viewport, layout, handle, siteHeader });
  const rendered = () =>
    layout.style.getPropertyValue("--reader-outline-width");
  return {
    viewport,
    layout,
    handle,
    siteHeader,
    capture,
    release,
    observe,
    rendered,
    resize(next: number) {
      width = next;
      observerCallback();
    },
    frame() {
      const next = frame;
      frame = undefined;
      next?.(0);
    },
    setHeaderRect(value: DOMRect) {
      rect.mockReturnValue(value);
    },
  };
}

function key(handle: HTMLElement, pressed: string) {
  const event = new KeyboardEvent("keydown", {
    key: pressed,
    cancelable: true,
  });
  handle.dispatchEvent(event);
  return event.defaultPrevented;
}

function pointer(handle: HTMLElement, type: string, x: number, pointerId = 1) {
  handle.dispatchEvent(
    new PointerEvent(type, { pointerId, clientX: x, button: 0 }),
  );
}

it("adjusts a bounded width with the keyboard and saves the preferred width", () => {
  const { handle, rendered } = mount(850);
  expect(rendered()).toBe("288px");
  expect(handle.getAttribute("aria-valuenow")).toBe("288");
  expect(handle.getAttribute("aria-valuemin")).toBe("176");
  expect(handle.getAttribute("aria-valuemax")).toBe("482");

  expect(key(handle, "ArrowLeft")).toBe(true);
  expect(rendered()).toBe("272px");
  expect(key(handle, "ArrowRight")).toBe(true);
  expect(rendered()).toBe("288px");
  expect(key(handle, "Home")).toBe(true);
  expect(rendered()).toBe("176px");
  expect(key(handle, "End")).toBe(true);
  expect(rendered()).toBe("482px");
  expect(key(handle, "Tab")).toBe(false);
  expect(localStorage.getItem(widthPreference)).toBe("482");
});

it("keeps the saved preference when the layout temporarily shrinks", () => {
  localStorage.setItem(widthPreference, "520");
  const ui = mount();
  expect(ui.rendered()).toBe("520px");
  ui.resize(800);
  ui.frame();
  expect(ui.rendered()).toBe("432px");
  expect(ui.handle.getAttribute("aria-valuemax")).toBe("432");
  expect(localStorage.getItem(widthPreference)).toBe("520");
  ui.resize(0);
  ui.frame();
  ui.resize(1100);
  ui.frame();
  expect(ui.rendered()).toBe("520px");
});

it("uses pointer capture during a drag and saves the final width", () => {
  const { handle, capture, release, rendered } = mount();
  pointer(handle, "pointerdown", 305);
  expect(capture).toHaveBeenCalledWith(1);
  expect(handle.hasAttribute("data-dragging")).toBe(true);
  pointer(handle, "pointermove", 440, 2);
  expect(rendered()).toBe("288px");
  pointer(handle, "pointermove", 425);
  expect(rendered()).toBe("408px");
  expect(localStorage.getItem(widthPreference)).toBeNull();
  pointer(handle, "pointerup", 425);
  expect(release).toHaveBeenCalledWith(1);
  expect(handle.hasAttribute("data-dragging")).toBe(false);
  expect(localStorage.getItem(widthPreference)).toBe("408");
});

it("does not save a clamped width when the viewport changes during an unmoved drag", () => {
  localStorage.setItem(widthPreference, "520");
  const ui = mount();
  pointer(ui.handle, "pointerdown", 531);
  ui.resize(800);
  ui.frame();
  expect(ui.rendered()).toBe("432px");
  pointer(ui.handle, "pointerup", 531);
  expect(localStorage.getItem(widthPreference)).toBe("520");
});

it.each(["pointercancel", "lostpointercapture"])(
  "restores the previously preferred width if a drag ends on %s",
  (event) => {
    localStorage.setItem(widthPreference, "310");
    const { handle, rendered } = mount();
    pointer(handle, "pointerdown", 321);
    pointer(handle, "pointermove", 590);
    expect(rendered()).toBe("560px");
    pointer(handle, event, 590);
    expect(rendered()).toBe("310px");
    expect(handle.hasAttribute("data-dragging")).toBe(false);
    expect(localStorage.getItem(widthPreference)).toBe("310");
    pointer(handle, "pointermove", 450);
    expect(rendered()).toBe("310px");
  },
);

it("mesure la hauteur du bandeau complet, y compris une éventuelle rangée d’alertes", () => {
  const ui = mount();
  expect(ui.observe.mock.calls.map(([element]) => element)).toEqual(
    expect.arrayContaining([ui.siteHeader, ui.layout]),
  );
  const metric = (name: string) => ui.viewport.style.getPropertyValue(name);
  expect(metric("--reader-header-height")).toBe("95px");
  expect(metric("--reader-header-bottom")).toBe("95px");
  ui.setHeaderRect(new DOMRect(0, 28, 1000, 56));
  window.dispatchEvent(new Event("scroll"));
  window.dispatchEvent(new Event("resize"));
  expect(window.requestAnimationFrame).toHaveBeenCalledTimes(1);
  ui.frame();
  expect(metric("--reader-header-height")).toBe("56px");
  expect(metric("--reader-header-bottom")).toBe("84px");
});

it("still resizes when browser storage access is denied", () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  const { handle, rendered } = mount();
  expect(key(handle, "ArrowRight")).toBe(true);
  expect(rendered()).toBe("304px");
});
