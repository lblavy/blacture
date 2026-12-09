// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import {
  captureBookmarkSelection,
  restoreBookmarkRange,
} from "../src/reader/bookmark-selection";

let contents: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = `
    <header>Outils</header>
    <main>
      <article data-reader-fragment="one"><p data-block-id="a">Une <em>phrase</em> ici.</p></article>
      <article data-reader-fragment="two"><p data-block-id="b">Autre passage.</p></article>
    </main>`;
  contents = document.querySelector("main")!;
});

function inlineRange() {
  const paragraph = contents.querySelector("p")!;
  const range = document.createRange();
  range.setStart(paragraph.querySelector("em")!.firstChild!, 1);
  range.setEnd(paragraph.lastChild!, 4);
  return range;
}

describe("bookmark text ranges", () => {
  it("uses block-relative offsets through inline markup and restores the exact text", () => {
    const selection = captureBookmarkSelection(contents, inlineRange())!;
    expect(selection).toEqual({
      start: { fragmentId: "one", blockId: "a", offset: 5 },
      end: { fragmentId: "one", blockId: "a", offset: 14 },
      quote: "hrase ici",
    });
    expect(restoreBookmarkRange(contents, selection)?.toString()).toBe(
      selection.quote,
    );
  });

  it("anchors forward across rendered fragments and refuses an absent end", () => {
    const range = inlineRange();
    const end = contents.querySelector('[data-block-id="b"]')!;
    range.setEnd(end.firstChild!, 5);
    const selection = captureBookmarkSelection(contents, range)!;
    expect(selection.end).toEqual({
      fragmentId: "two",
      blockId: "b",
      offset: 5,
    });
    expect(restoreBookmarkRange(contents, selection)?.toString()).toBe(
      range.toString(),
    );
    end.remove();
    expect(restoreBookmarkRange(contents, selection)).toBeUndefined();
  });

  it("does not paint text whose content or boundaries no longer match", () => {
    const selection = captureBookmarkSelection(contents, inlineRange())!;
    contents.querySelector("em")!.textContent = "source";
    expect(restoreBookmarkRange(contents, selection)).toBeUndefined();
    expect(
      restoreBookmarkRange(contents, {
        ...selection,
        end: { ...selection.end, offset: 80 },
      }),
    ).toBeUndefined();
  });

  it("ignores an empty selection or one outside the reading area", () => {
    const range = inlineRange();
    range.collapse();
    expect(captureBookmarkSelection(contents, range)).toBeUndefined();
    range.setStart(document.querySelector("header")!.firstChild!, 0);
    expect(captureBookmarkSelection(contents, range)).toBeUndefined();
  });
});
