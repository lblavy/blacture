// @vitest-environment node
import { getDocument, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { convertPdf } from "../src/format-import/pdf";
import { collectPdfIllustrations } from "../src/format-import/pdf-images";
import { importConvertedPublication } from "../src/import";
import { fixturePdf, fixtureTaggedPdf } from "./fixtures/pdf-format";

const encode = (value: string) => new TextEncoder().encode(value);

describe("conversion du PDF vers le lecteur Blacture", () => {
  it("retrouve le titre, le sommaire, le texte continu et son illustration", async () => {
    const document = await convertPdf(fixturePdf());
    expect(document.title).toBe("Chroniques du jardin");
    expect(document.html).toMatch(/<h1(?: [^>]*)?>Le verger<\/h1>/u);
    expect(document.html).toContain(
      "<p>Une premiere ligne dans le meme paragraphe.</p>",
    );
    expect(document.html).toContain("<em>Lune tranquille.</em>");
    expect(document.html).toMatch(
      /Lune tranquille\.[^]*<img[^>]+data:image\/png;base64,[^>]+>[^]*Sous l’illustration\./u,
    );
    expect(document.html).toContain(
      '<a href="#pdf-page-1">Sous l’illustration.</a>',
    );
  });

  it("utilise un titre typographique quand le PDF ne fournit aucun sommaire", async () => {
    const document = await convertPdf(fixturePdf({ outline: false }));
    expect(document.html).toMatch(/<h1(?: [^>]*)?>Le verger<\/h1>/u);
  });

  it("invite à obtenir une version texte pour un PDF sans texte", async () => {
    await expect(convertPdf(fixturePdf({ text: false }))).rejects.toThrow(
      /texte sélectionnable/u,
    );
  });

  it("explique que le fichier PDF est illisible", async () => {
    await expect(convertPdf(encode("%PDF-1.4\nformat cassé"))).rejects.toThrow(
      /PDF est illisible/u,
    );
  });

  it("explique la limite lorsqu’une illustration excède le budget de décodage", async () => {
    await expect(convertPdf(fixturePdf({ imageSize: 4000 }))).rejects.toThrow(
      /page 1 du PDF.*illustrations sont allégées/u,
    );
  });

  it("arrête l’émission des illustrations avant de dépasser le budget restant", async () => {
    const task = getDocument({
      data: fixturePdf(),
      verbosity: VerbosityLevel.ERRORS,
    });
    try {
      const page = await (await task.promise).getPage(1);
      await expect(
        collectPdfIllustrations(page, 100, () => undefined),
      ).rejects.toThrow(/illustrations de ce PDF sont trop volumineuses/u);
    } finally {
      await task.destroy();
    }
  });

  it("conserve un renvoi vers une page blanche", async () => {
    const publication = await convertPdf(
      fixturePdf({ blankDestination: true }),
    );
    const book = await importConvertedPublication(publication, "a".repeat(64));
    expect(book.diagnostics).toHaveLength(0);
    expect(book.destinations["pdf-page-2"]).toBeDefined();
  });

  it("suit l’ordre des colonnes fourni par le PDF", async () => {
    const publication = await convertPdf(fixturePdf({ twoColumns: true }));
    expect(publication.html).toMatch(
      /Gauche 1\.[^]*Gauche 2\.[^]*Droite 1\.[^]*Droite 2\./u,
    );
  });

  it("utilise la structure éditoriale d’un PDF balisé et signale les tableaux simplifiés", async () => {
    const publication = await convertPdf(fixtureTaggedPdf());
    expect(publication.title).toBeUndefined();
    expect(publication.warnings).toEqual(["simplified-structure"]);
    expect(publication.html).toContain(
      '<h1 id="pdf-page-1">Le jardin &amp; la lune</h1>',
    );
    expect(publication.html).toContain("<h2>Le verger</h2>");
    expect(publication.html).toContain(
      "<p>Ligne longue toujours ensemble.</p>",
    );
    expect(publication.html).toContain(
      "<blockquote><p>Une citation.</p></blockquote>",
    );
    expect(publication.html).toContain(
      '<p class="caption"><a href="https://example.test/illustration">Legende du verger.</a></p>',
    );
    expect(publication.html).toContain(
      '<a href="#pdf-page-1">Cellule alpha.</a>',
    );
    expect(publication.html).not.toContain("Annotation sans lien");
  });
});
