import { expect, it } from "vitest";
import { importConvertedPublication } from "../src/import";
import { encodeEditionPackage } from "../src/sync/edition-package";

it("imports converted HTML into the common reader with stable IDs and safe content", async () => {
  const publication = {
    title: "Guide synthétique",
    html: `<h1 id="guide">Guide</h1><p><strong>Texte</strong> <a href="#sentier">suite</a></p>
<h2 id="sentier">Sentier</h2><p onclick="alert(1)"><em>道</em></p><script>unsafe()</script>`,
    warnings: ["simplified-structure"] as const,
  };
  const editionId = "a".repeat(64);
  const reportLoss = () => {};
  const book = await importConvertedPublication(publication, editionId, {
    title: "nom-du-fichier",
    onReadingLoss: reportLoss,
  });
  expect(book.title).toBe("Guide synthétique");
  expect(book.editionId).toBe(editionId);
  expect(book.sections.map(({ title }) => title)).toEqual(["Guide", "Sentier"]);
  expect(book.sections[1]?.parentId).toBe(book.sections[0]?.id);
  const html = book.fragments.map((fragment) => fragment.html).join("");
  expect(html).toContain("data-target-anchor");
  expect(html).toContain("<strong>Texte</strong>");
  expect(html).toContain("<em>道</em>");
  expect(html).not.toMatch(/onclick|script|unsafe\(/u);
  expect(book.diagnostics).toContainEqual({
    code: "simplified-structure",
    severity: "warning",
    count: 1,
  });
  expect(encodeEditionPackage(book).length).toBeGreaterThan(0);
  expect(await importConvertedPublication(publication, editionId)).toEqual(
    book,
  );
});

it("stops a conversion that produces no readable content", async () => {
  const book = await importConvertedPublication({ html: "<div></div>" }, "id");
  expect(book.diagnostics).toContainEqual({
    code: "empty-document",
    severity: "error",
    count: 1,
  });
});

it("keeps converted prose readable when a removed element was a link target", async () => {
  const book = await importConvertedPublication(
    {
      html: `<p>Texte à lire et <a href="#video">illustration</a>.</p><video id="video"></video>`,
    },
    "edition",
  );
  expect(book.fragments[0]?.html).toContain("Texte à lire");
  expect(book.diagnostics).toContainEqual({
    code: "unresolved-anchor",
    severity: "warning",
    count: 1,
  });
  expect(book.diagnostics.some(({ severity }) => severity === "error")).toBe(
    false,
  );
});
