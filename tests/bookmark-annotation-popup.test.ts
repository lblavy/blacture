// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
  positionSelectionToolbar,
  selectionToolbarPosition,
} from "../src/reader/bookmark-annotation-popup";

const viewport = new DOMRect(0, 0, 320, 640);
const toolbar = { width: 200, height: 48 };

describe("selection toolbar positioning", () => {
  it("positions both actions below a visible selection and keeps them inside the phone viewport", () => {
    const position = selectionToolbarPosition(
      new DOMRect(260, 200, 45, 28),
      toolbar,
      viewport,
      92,
    );
    expect(position).toEqual({ left: 112, top: 236 });
  });

  it("opens above a selection close to the bottom", () => {
    const { top } = selectionToolbarPosition(
      new DOMRect(40, 588, 80, 28),
      toolbar,
      viewport,
      92,
    );
    expect(top + toolbar.height).toBeLessThan(588);
  });

  it("respects the visible viewport offsets when zoomed", () => {
    const position = selectionToolbarPosition(
      new DOMRect(100, 140, 34, 24),
      toolbar,
      new DOMRect(95, 140, 220, 320),
      80,
    );
    expect(position).toEqual({ left: 103, top: 172 });
  });

  it("hides the toolbar when the selected text leaves the viewport", () => {
    const tools = document.createElement("div");
    const header = document.createElement("header");
    const range = document.createRange();
    let rect = new DOMRect(60, 170, 45, 28);
    Object.defineProperty(range, "getClientRects", { value: () => [rect] });
    positionSelectionToolbar(tools, header, range);
    expect(tools.hasAttribute("data-anchored")).toBe(true);
    rect = new DOMRect(60, window.innerHeight + 20, 45, 28);
    positionSelectionToolbar(tools, header, range);
    expect(tools.hasAttribute("data-anchored")).toBe(false);
  });
});
