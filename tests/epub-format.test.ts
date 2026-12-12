import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { convertEpub } from "../src/format-import/epub";
import { importConvertedPublication } from "../src/import";
import { createEpubFixture as epub, png, xhtml } from "./fixtures/epub-format";

function parseResult(html: string) {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("conversion EPUB vers le lecteur Blacture", () => {
  it("lit le spine dans l’ordre et préserve le sommaire hiérarchique EPUB 3", async () => {
    const result = await convertEpub(epub());
    const doc = parseResult(result.html);

    expect(result.title).toBe("Les chemins du verger");
    expect(result.warnings ?? []).toEqual([]);
    expect(
      [...doc.querySelectorAll("h1, h2")].map((heading) => [
        heading.tagName,
        heading.textContent,
      ]),
    ).toEqual([
      ["H1", "Ouverture"],
      ["H2", "Détail"],
      ["H1", "Suite"],
    ]);
    expect(doc.body.textContent).toMatch(
      /Premier passage.*Passage du milieu.*Dernier passage/su,
    );
    expect(doc.querySelector("em")?.textContent).toBe("en italique");
    expect(doc.querySelector("figcaption")?.textContent).toBe("Le verger");
    expect(doc.querySelector("img")?.getAttribute("src")).toBe(
      `data:image/png;base64,${png}`,
    );

    const links = [...doc.querySelectorAll("a")].map((link) =>
      link.getAttribute("href")!,
    );
    expect(new Set(links).size).toBe(2);
    expect(doc.getElementById(links[0]!.slice(1))?.textContent).toBe(
      "Dernier passage.",
    );
    expect(doc.getElementById(links[1]!.slice(1))?.textContent).toContain(
      "Passage du milieu.",
    );
  });

  it("conserve les niveaux du sommaire NCX d’un EPUB 2", async () => {
    const result = await convertEpub(epub({ version: "2.0" }));
    const doc = parseResult(result.html);
    expect(doc.querySelector("h1")?.textContent).toBe("Ouverture NCX");
    expect(doc.querySelector("h2")?.textContent).toBe("Détail NCX");
  });

  it("conserve des paragraphes séparés pour la progression du lecteur commun", async () => {
    const publication = await convertEpub(
      epub({
        extra: {
          "OEBPS/premier.xhtml": xhtml(`<section id="section">
        <p>Un premier paragraphe.</p><div id="detail"><p>Un deuxième paragraphe.</p><p>Un troisième paragraphe.</p></div>
      </section>`),
        },
      }),
    );
    const book = await importConvertedPublication(publication, "f".repeat(64));
    const doc = parseResult(book.fragments.map(({ html }) => html).join("\n"));
    expect(
      doc.querySelectorAll("p[data-block-id]").length,
    ).toBeGreaterThanOrEqual(4);
    expect(book.destinations["epub-1"]).toBeDefined();
    expect(book.destinations["epub-1-detail"]).toBeDefined();
    expect(book.destinations["epub-1-section"]).toBeDefined();
  });

  it("associe l’ancre de chapitre au premier titre sans créer une introduction vide", async () => {
    const publication = await convertEpub(
      epub({
        extra: {
          "OEBPS/premier.xhtml":
            xhtml(`<section id="section"><h1 id="original">Ouverture</h1>
        <p>Un premier paragraphe.</p><div id="detail"><p>Un deuxième paragraphe.</p></div>
      </section>`),
        },
      }),
    );
    const book = await importConvertedPublication(publication, "f".repeat(64));
    expect(book.sections[0]?.title).toBe("Ouverture");
    expect(book.destinations["epub-1"]?.fragmentId).toBe(
      book.sections[0]?.fragmentIds[0],
    );
    expect(book.destinations["epub-1-original"]?.fragmentId).toBe(
      book.sections[0]?.fragmentIds[0],
    );
  });

  it("signale une image distante et conserve sa description sans l’intégrer", async () => {
    const result = await convertEpub(
      epub({
        extra: {
          "OEBPS/premier.xhtml": xhtml(
            '<p>Un paysage.</p><img src="https://example.test/illustration.png" alt="Une colline"/>',
          ),
        },
      }),
    );
    expect(result.warnings).toContain("incomplete-content");
    expect(result.html).not.toContain("example.test");
    expect(parseResult(result.html).body.textContent).toContain("Une colline");
  });

  it("reproduit une couverture SVG composée d’une seule image raster intégrée", async () => {
    const result = await convertEpub(
      epub({
        extra: {
          "OEBPS/premier.xhtml":
            xhtml(`<p>Premier passage.</p><div id="detail"><p>Le texte.</p></div>
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
        <title>Le verger</title><image xlink:href="./images/%70ommier.png"/></svg>`),
        },
      }),
    );
    const doc = parseResult(result.html);
    expect(result.warnings ?? []).toEqual([]);
    expect(doc.querySelector("img")?.getAttribute("src")).toBe(
      `data:image/png;base64,${png}`,
    );
    expect(doc.querySelector("img")?.getAttribute("alt")).toBe("Le verger");
  });

  it("conserve les appels de notes et écarte les liens hors archive non autorisés", async () => {
    const result = await convertEpub(
      epub({
        extra: {
          "OEBPS/premier.xhtml":
            xhtml(`<p>Premier passage <a epub:type="noteref" href="#note">1</a>.</p>
        <aside epub:type="footnote" id="note">Texte de la note.</aside>
        <div id="detail"><p><a href="javascript:alert(1)">Lien actif</a> <a href="../../ailleurs.xhtml">Lien absent</a>
          <a href="https://example.test/guide">Un guide</a></p></div>`),
        },
      }),
    );
    const doc = parseResult(result.html);
    expect(result.warnings).toEqual(["incomplete-content"]);
    expect(
      doc.querySelector("a[data-footnote-ref]")?.getAttribute("href"),
    ).toBe(`#${doc.querySelector("[role='doc-footnote']")?.id}`);
    expect(
      [...doc.querySelectorAll("a")]
        .slice(1, 4)
        .map((link) => link.getAttribute("href")),
    ).toEqual([null, null, "https://example.test/guide"]);
  });

  it("importe un EPUB avec des polices obfusquées et un sommaire incomplet", async () => {
    const result = await convertEpub(
      epub({
        extra: {
          "META-INF/encryption.xml":
            '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><CipherData><CipherReference URI="OEBPS/font.ttf"/></CipherData></EncryptedData></encryption>',
          "OEBPS/font.ttf": new Uint8Array([0, 1, 0, 0]),
          "OEBPS/nav.xhtml": xhtml(
            '<nav epub:type="toc"><ol><li><a href="absent.xhtml">Absent</a></li><li><a href="second.xhtml">Suite</a></li></ol></nav>',
          ),
        },
      }),
    );
    expect(result.warnings).toEqual(["simplified-structure"]);
    expect(parseResult(result.html).body.textContent).toContain(
      "Premier passage 道",
    );
  });

  it("recrée les niveaux de titres sans perdre la langue ni les repères accessibles", async () => {
    const result = await convertEpub(
      epub({
        extra: {
          "OEBPS/premier.xhtml": xhtml(`<section xml:lang="ar" dir="rtl">
        <p id="legend" aria-describedby="note">Un texte annoté.</p>
        <h4 id="detail" lang="fr" dir="ltr">Détail</h4>
        <p id="detail">Un identifiant source répété.</p>
        <section epub:type="endnotes" id="note"><p>Note de lecture.</p></section>
      </section>`),
        },
      }),
    );
    const doc = parseResult(result.html);
    const heading = doc.querySelector("h2");
    expect(heading?.textContent).toBe("Détail");
    expect(heading?.getAttribute("lang")).toBe("fr");
    expect(heading?.getAttribute("dir")).toBe("ltr");
    expect(doc.querySelectorAll("#epub-1-detail")).toHaveLength(1);
    expect(doc.querySelector("#epub-1-legend")?.getAttribute("lang")).toBe(
      "ar",
    );
    expect(doc.querySelector("#epub-1-legend")?.getAttribute("dir")).toBe(
      "rtl",
    );
    expect(
      doc.querySelector("#epub-1-legend")?.getAttribute("aria-describedby"),
    ).toBe("epub-1-note");
    expect(doc.querySelector("[data-footnotes]#epub-1-note")?.textContent).toBe(
      "Note de lecture.",
    );
  });

  it("utilise les titres du chapitre lorsque le sommaire est illisible", async () => {
    const result = await convertEpub(epub({ omit: ["OEBPS/nav.xhtml"] }));
    expect(result.warnings).toEqual(["simplified-structure"]);
    expect(parseResult(result.html).querySelector("h1")?.textContent).toBe(
      "Suite",
    );
    expect(parseResult(result.html).body.textContent).toContain(
      "Premier passage 道",
    );
  });

  it.each([true, false])(
    "lit les chapitres XHTML avec BOM UTF-16 (little endian %s)",
    async (littleEndian) => {
      const source = xhtml(
        '<p>Un passage encodé 道.</p><p id="detail">Le détail.</p>',
      );
      const bytes = new Uint8Array((source.length + 1) * 2);
      const view = new DataView(bytes.buffer);
      view.setUint16(0, 0xfeff, littleEndian);
      for (let index = 0; index < source.length; index += 1)
        view.setUint16((index + 1) * 2, source.charCodeAt(index), littleEndian);
      const result = await convertEpub(
        epub({ extra: { "OEBPS/premier.xhtml": bytes } }),
      );
      expect(result.warnings).toEqual([]);
      expect(parseResult(result.html).body.textContent).toContain(
        "Un passage encodé 道.",
      );
    },
  );

  it("conserve les images locales réutilisées et signale une image intégrée invalide", async () => {
    const result = await convertEpub(
      epub({
        extra: {
          "OEBPS/premier.xhtml": xhtml(`<p>Dans le verger.</p><div id="detail">
        <img src="images/pommier.png" alt="Un pommier"/><img src="images/pommier.png" alt="Le même pommier"/>
        <img src="data:image/png;base64,${png}" alt="Image incluse"/>
        <img src="data:image/png;base64,not-a-png" alt="Description conservée" id="fallback"/>
      </div>`),
        },
      }),
    );
    expect(result.warnings).toEqual(["incomplete-content"]);
    const doc = parseResult(result.html);
    expect(
      [...doc.querySelectorAll("img")].map((image) =>
        image.getAttribute("src"),
      ),
    ).toEqual(Array<string>(3).fill(`data:image/png;base64,${png}`));
    expect(doc.querySelector("#epub-1-fallback")?.textContent).toBe(
      "Description conservée",
    );
  });

  it("borne les octets cumulés des chapitres répétés dans le spine", async () => {
    const bytes = epub({
      spine: '<itemref idref="first"/>'.repeat(13),
      extra: {
        "OEBPS/premier.xhtml": xhtml(`<p>${"a".repeat(1024 * 1024)}</p>`),
      },
    });
    const message = await convertEpub(bytes).then(
      () => "Import accepté",
      (error: unknown) =>
        error instanceof Error ? error.message : "Erreur inconnue",
    );
    expect(message).toMatch(/dépasse la taille/u);
  });

  it.each([
    ["archive illisible", () => strToU8("invalid EPUB"), /EPUB.+illisible/u],
    [
      "identifiant de format absent",
      () => epub({ omit: ["mimetype"] }),
      /EPUB.+illisible/u,
    ],
    [
      "fichier de métadonnées absent",
      () => epub({ omit: ["OEBPS/contenu.opf"] }),
      /EPUB.+illisible/u,
    ],
    [
      "version de format non prise en charge",
      () => epub({ version: "4.0" }),
      /version du format EPUB est incompatible/u,
    ],
    ["ordre de lecture vide", () => epub({ spine: "" }), /chapitre/u],
    [
      "fichier de chapitre absent",
      () => epub({ omit: ["OEBPS/premier.xhtml"] }),
      /chapitre/u,
    ],
    [
      "chapitre sans corps",
      () =>
        epub({
          extra: {
            "OEBPS/premier.xhtml":
              "<html><head><title>Livre</title></head></html>",
          },
        }),
      /chapitre/u,
    ],
    [
      "chapitre manquant",
      () => epub({ spine: '<itemref idref="missing"/>' }),
      /chapitre/u,
    ],
    [
      "chapitre mal formé",
      () =>
        epub({ extra: { "OEBPS/premier.xhtml": xhtml("<p>Fermeture</div>") } }),
      /chapitre/u,
    ],
    [
      "chemin d’archive invalide",
      () => epub({ extra: { "../ailleurs.txt": "Texte" } }),
      /EPUB.+illisible/u,
    ],
    [
      "mise en page imposée",
      () =>
        epub({
          metadata: '<meta property="rendition:layout">pre-paginated</meta>',
        }),
      /mise en page fixe/u,
    ],
    [
      "surcharge de mise en page",
      () =>
        epub({
          spine:
            '<itemref idref="first" properties="rendition:layout-pre-paginated"/>',
        }),
      /mise en page fixe/u,
    ],
    [
      "contenu chiffré",
      () =>
        epub({
          extra: {
            "META-INF/encryption.xml":
              '<encryption><EncryptedData><EncryptionMethod Algorithm="urn:drm"/><CipherData><CipherReference URI="OEBPS/premier.xhtml"/></CipherData></EncryptedData></encryption>',
          },
        }),
      /protégé/u,
    ],
  ])(
    "refuse %s avec un message exploitable",
    async (_label, payload, message) => {
      await expect(convertEpub(payload())).rejects.toThrow(message);
    },
  );
});
