import { describe, expect, it } from "vitest";
import markup from "../index.html?raw";

describe("private text fields", () => {
  it("disables browser spell checking, automatic correction and autocomplete on search, notes and folder names", () => {
    const page = new DOMParser().parseFromString(markup, "text/html");
    const fields = page.querySelectorAll(
      'input[type="search"], input[type="text"], textarea',
    );
    expect(fields.length).toBeGreaterThanOrEqual(4);
    for (const field of fields) {
      expect(field.getAttribute("spellcheck")).toBe("false");
      expect(field.getAttribute("autocorrect")).toBe("off");
      expect(field.getAttribute("autocomplete")).toBe("off");
    }
  });
});
