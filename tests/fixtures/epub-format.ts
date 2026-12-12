import { strToU8, zipSync, type ZippableFile } from "fflate";

export const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";

export const xhtml = (body: string) => `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Livre de test</title></head><body>${body}</body></html>`;

const nav = xhtml(`<nav epub:type="toc"><ol>
<li><a href="premier.xhtml">Ouverture</a><ol>
<li><a href="premier.xhtml#detail">Détail</a></li>
</ol></li><li><a href="second.xhtml">Suite</a></li></ol></nav>`);

interface FixtureOptions {
  version?: string;
  metadata?: string;
  spine?: string;
  extra?: Record<string, string | Uint8Array>;
  omit?: readonly string[];
}

export function createEpubFixture({
  version = "3.0",
  metadata = "",
  spine,
  extra,
  omit,
}: FixtureOptions = {}) {
  const contents: Record<string, string | Uint8Array> = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/contenu.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    "OEBPS/contenu.opf": `<package xmlns="http://www.idpf.org/2007/opf" version="${version}">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Les chemins du verger</dc:title>${metadata}</metadata>
    <manifest>
      <item id="second" href="second.xhtml" media-type="application/xhtml+xml"/>
      <item id="first" href="premier.xhtml" media-type="application/xhtml+xml"/>
      <item id="navigation" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
      <item id="toc" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
      <item id="image" href="images/pommier.png" media-type="image/png"/>
    </manifest><spine toc="toc">${spine ?? '<itemref idref="first"/><itemref idref="second"/>'}</spine></package>`,
    "OEBPS/nav.xhtml": nav,
    "OEBPS/toc.ncx": `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
      <navPoint><navLabel><text>Ouverture NCX</text></navLabel><content src="premier.xhtml"/>
        <navPoint><navLabel><text>Détail NCX</text></navLabel><content src="premier.xhtml#detail"/></navPoint>
      </navPoint><navPoint><navLabel><text>Suite NCX</text></navLabel><content src="second.xhtml"/></navPoint>
    </navMap></ncx>`,
    "OEBPS/premier.xhtml":
      xhtml(`<p>Premier passage 道 <em>en italique</em>.</p>
      <div id="detail"><p>Passage du milieu.</p></div>
      <p><a href="second.xhtml#detail">Aller plus loin</a></p>
      <figure><img src="images/pommier.png" alt="Un pommier"/><figcaption>Le verger</figcaption></figure>`),
    "OEBPS/second.xhtml": xhtml(
      `<h1>Suite</h1><p id="detail">Dernier passage.</p><p><a href="premier.xhtml#detail">Retour</a></p>`,
    ),
    "OEBPS/images/pommier.png": Uint8Array.from(atob(png), (byte) =>
      byte.charCodeAt(0),
    ),
    ...extra,
  };
  return zipSync(
    Object.fromEntries(
      Object.entries(contents)
        .filter(([name]) => !omit?.includes(name))
        .map(([name, value]): [string, ZippableFile] => {
          const bytes = typeof value === "string" ? strToU8(value) : value;
          return [name, name === "mimetype" ? [bytes, { level: 0 }] : bytes];
        }),
    ),
  );
}
