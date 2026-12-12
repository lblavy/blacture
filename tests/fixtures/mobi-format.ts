const encoder = new TextEncoder();
export const fixturePixel =
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGPQja9FQ89O9KAhhlFFAIjAnJFx1hCGAAAAAElFTkSuQmCC";

interface FixtureOptions {
  compression?: number;
  encrypted?: number;
  version?: number;
  encoding?: number;
  trailingFlags?: number;
  textSize?: number;
  storedText?: Uint8Array;
  image?: Uint8Array;
}

export function mobi(
  plain: Uint8Array,
  options: FixtureOptions = {},
): Uint8Array<ArrayBuffer> {
  const title = encoder.encode("Un récit synthétique");
  const header = new Uint8Array(264 + title.length);
  const view = new DataView(header.buffer);
  view.setUint16(0, options.compression ?? 1);
  view.setUint32(4, options.textSize ?? plain.length);
  view.setUint16(8, 1);
  view.setUint16(10, Math.max(4096, plain.length));
  view.setUint16(12, options.encrypted ?? 0);
  header.set(encoder.encode("MOBI"), 16);
  view.setUint32(20, 248);
  view.setUint32(24, 2);
  view.setUint32(28, options.encoding ?? 65001);
  view.setUint32(36, options.version ?? 6);
  view.setUint32(84, 264);
  view.setUint32(88, title.length);
  view.setUint32(108, options.image ? 2 : 0xffffffff);
  view.setUint16(242, options.trailingFlags ?? 0);
  header.set(title, 264);
  return palmDatabase(
    [header, options.storedText ?? plain, options.image].filter(
      (record) => record !== undefined,
    ),
  );
}

function palmDatabase(records: Uint8Array[]) {
  const dataOffset = 78 + 8 * records.length;
  const bytes = new Uint8Array(
    dataOffset + records.reduce((size, record) => size + record.length, 0),
  );
  const file = new DataView(bytes.buffer);
  bytes.set(encoder.encode("BOOKMOBI"), 60);
  file.setUint16(76, records.length);
  let offset = dataOffset;
  for (const [index, record] of records.entries()) {
    file.setUint32(78 + 8 * index, offset);
    bytes.set(record, offset);
    offset += record.length;
  }
  return bytes;
}

function bookWithContents() {
  const cover =
    '<html><head><guide><reference type="toc" filepos="0000000000"></guide></head><body>';
  const contents =
    '<p>Sommaire</p><ol><li><a filepos="1111111111">Une partie</a><ol><li><a filepos="2222222222">Premier chapitre</a></li></ol></li></ol>';
  const section =
    '<p align="center"><b>Une partie</b></p><p>Élan du récit.</p>';
  const chapter =
    '<p align="center">Premier chapitre</p><p>Notre récit <em>continue</em>.</p><img alt="Détail" recindex="00001">';
  const pageBreak = "<mbp:pagebreak/>";
  let markup =
    cover +
    contents +
    pageBreak +
    section +
    pageBreak +
    chapter +
    "</body></html>";
  for (const [index, landmark] of [contents, section, chapter].entries()) {
    const position = encoder.encode(
      markup.slice(0, markup.indexOf(landmark)),
    ).length;
    markup = markup.replace(
      String(index).repeat(10),
      String(position).padStart(10, "0"),
    );
  }
  return encoder.encode(markup);
}

export function createMobiFixture(): Uint8Array<ArrayBuffer> {
  return mobi(bookWithContents(), {
    image: Uint8Array.from(atob(fixturePixel), (char) => char.charCodeAt(0)),
  });
}
