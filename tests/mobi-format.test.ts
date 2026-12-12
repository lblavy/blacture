import { describe, expect, it } from "vitest";
import { convertMobi } from "../src/format-import/mobi";

import { createMobiFixture, fixturePixel, mobi } from "./fixtures/mobi-format";

const encoder = new TextEncoder();
function literalPalmDoc(bytes: Uint8Array): number[] {
  const result: number[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8) {
    const literal = bytes.subarray(offset, offset + 8);
    result.push(literal.length, ...literal);
  }
  return result;
}

describe("conversion du MOBI classique", () => {
  it("reconstruit la hiérarchie du sommaire et garde la mise en forme, les liens et l’illustration", async () => {
    const result = await convertMobi(createMobiFixture());
    const article = document.createElement("article");
    article.innerHTML = result.html;
    expect(result.title).toBe("Un récit synthétique");
    expect(
      [...article.querySelectorAll("h1, h2")].map((node) => [
        node.nodeName,
        node.textContent,
      ]),
    ).toEqual([
      ["H1", "Une partie"],
      ["H2", "Premier chapitre"],
    ]);
    expect(article.querySelector("h1 strong, h1 b")?.textContent).toBe(
      "Une partie",
    );
    expect(article.querySelector("em")?.textContent).toBe("continue");
    expect(article.querySelector("img")?.getAttribute("src")).toBe(
      `data:image/png;base64,${fixturePixel}`,
    );
    const links = [...article.querySelectorAll("a[href]")];
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      [...article.querySelectorAll("h1, h2")].map(
        (heading) => `#${heading.id}`,
      ),
    );
    expect(
      article.querySelector("guide, reference, [filepos], mbp\\:pagebreak"),
    ).toBeNull();
  });

  it("décompresse les littéraux PalmDOC et retire les deux types de fin d’enregistrement", async () => {
    const markup = encoder.encode("<h1>Éclair</h1><p>有 du texte.</p>");
    const compressed = Uint8Array.from([
      ...literalPalmDoc(markup),
      0x00,
      0x55,
      0x82,
    ]);
    const result = await convertMobi(
      mobi(markup, {
        compression: 2,
        storedText: compressed,
        trailingFlags: 3,
      }),
    );
    expect(result.html).toContain("<h1>Éclair</h1><p>有 du texte.</p>");
  });

  it("décompresse les références arrière et les paires commençant par une espace", async () => {
    const markup = encoder.encode("<p>aaaaa A</p>");
    const compressed = Uint8Array.from([
      ...encoder.encode("<p>a"),
      0x80,
      0x09,
      0xc1,
      ...encoder.encode("</p>"),
    ]);
    const result = await convertMobi(
      mobi(markup, { compression: 2, storedText: compressed }),
    );
    expect(result.html).toContain("<p>aaaaa A</p>");
  });

  it("décode aussi les ouvrages encodés en Windows-1252", async () => {
    const markup = Uint8Array.from([
      ...encoder.encode("<p>caf"),
      0xe9,
      ...encoder.encode("</p>"),
    ]);
    const result = await convertMobi(mobi(markup, { encoding: 1252 }));
    expect(result.html).toContain("<p>café</p>");
  });

  it("annonce les liens impossibles à rejoindre et garde la description des images manquantes", async () => {
    const markup = encoder.encode(
      '<p><a filepos="99999">Un lieu</a><a filepos="incorrect">Un autre</a> <img recindex="2" alt="Un arbre"></p>',
    );
    const result = await convertMobi(mobi(markup));
    expect(result.warnings).toEqual(["incomplete-content"]);
    expect(result.html).toContain("<a>Un lieu</a><a>Un autre</a>");
    expect(result.html).toContain("<span>Un arbre</span>");
  });

  it("préserve une image réutilisée et signale une ressource d’un autre type", async () => {
    const markup = encoder.encode(
      '<p><img recindex="1"><img recindex="1"><img alt="Schéma" recindex="3"></p>',
    );
    const result = await convertMobi(
      mobi(markup, {
        image: Uint8Array.from(atob(fixturePixel), (char) =>
          char.charCodeAt(0),
        ),
      }),
    );
    expect(result.html.match(/data:image\/png/gu)).toHaveLength(2);
    expect(result.html).toContain("<span>Schéma</span>");
    expect(result.warnings).toEqual(["incomplete-content"]);
    const unreadable = await convertMobi(
      mobi(markup, {
        image: encoder.encode("Données autres qu’une image"),
      }),
    );
    expect(unreadable.html).not.toContain("<img");
  });

  it("refuse avant allocation une taille de texte disproportionnée pour le lecteur", async () => {
    const markup = encoder.encode("<p>Quelques mots.</p>");
    const bytes = mobi(markup, { textSize: 32 * 1024 * 1024 + 1 });
    await expect(convertMobi(bytes)).rejects.toThrow(/trop volumineux/iu);
  });

  it("refuse une longueur de bande-annonce incohérente", async () => {
    const markup = encoder.encode("<p>Quelques mots.</p>");
    const invalid = Uint8Array.of(...markup, 0xff);
    await expect(
      convertMobi(mobi(markup, { storedText: invalid, trailingFlags: 2 })),
    ).rejects.toThrow(/endommagé/iu);
  });

  it.each([
    [{ encrypted: 2 }, /protégé/iu],
    [{ version: 8 }, /version/iu],
    [{ compression: 17480 }, /compression/iu],
    [{ encoding: 0 }, /encodage/iu],
    [{ textSize: 1 }, /invalide|endommagé/iu],
    [
      { compression: 2, storedText: Uint8Array.of(0x80, 0) },
      /invalide|endommagé/iu,
    ],
  ] as const)(
    "refuse les fichiers incompatibles ou incomplets (%o)",
    async (options, message) => {
      await expect(
        convertMobi(mobi(encoder.encode("<p>Texte</p>"), options)),
      ).rejects.toThrow(message);
    },
  );

  it("signale un fichier arbitraire renommé en MOBI", async () => {
    await expect(
      convertMobi(encoder.encode("Ce fichier est un texte.")),
    ).rejects.toThrow(/MOBI/u);
  });

  it("refuse une table d’enregistrements tronquée ou désordonnée", async () => {
    const bytes = mobi(encoder.encode("<p>Texte</p>"));
    await expect(convertMobi(bytes.subarray(0, 80))).rejects.toThrow(
      /endommagé/iu,
    );
    const view = new DataView(bytes.buffer);
    view.setUint32(86, view.getUint32(78));
    await expect(convertMobi(bytes)).rejects.toThrow(/endommagé/iu);
  });
});
