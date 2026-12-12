const encode = (value: string) => new TextEncoder().encode(value);

function pageContents(text: boolean, twoColumns: boolean) {
  return [
    ...(text
      ? [
          "BT /F2 22 Tf 56 732 Td (Le verger) Tj ET",
          "BT /F1 12 Tf 56 704 Td (Une premiere ligne) Tj 0 -15 Td (dans le meme paragraphe.) Tj ET",
          "BT /F3 12 Tf 56 670 Td (Lune tranquille.) Tj ET",
        ]
      : []),
    "q 70 0 0 40 56 560 cm /Img Do Q",
    ...(text ? ["BT /F1 12 Tf 56 540 Td (Sous l'illustration.) Tj ET"] : []),
    ...(twoColumns
      ? [
          "BT /F1 12 Tf 56 520 Td (Gauche 1.) Tj 0 -35 Td (Gauche 2.) Tj ET",
          "BT /F1 12 Tf 230 520 Td (Droite 1.) Tj 0 -35 Td (Droite 2.) Tj ET",
        ]
      : []),
  ].join("\n");
}

export function fixturePdf({
  text = true,
  outline = true,
  imageSize = 2,
  blankDestination = false,
  twoColumns = false,
} = {}) {
  const contents = pageContents(text, twoColumns);
  const { kids, destination, pages } = blankDestination
    ? {
        kids: "/Count 2 /Kids [3 0 R 13 0 R]",
        destination: "13 0 R /Fit",
        pages: [
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 800] /Resources << >> >>",
        ],
      }
    : {
        kids: "/Count 1 /Kids [3 0 R]",
        destination: "3 0 R /XYZ 56 748 null",
        pages: [],
      };
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${outline ? "/Outlines 9 0 R" : ""} >>`,
    `<< /Type /Pages ${kids} >>`,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 800] /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> /XObject << /Img 8 0 R >> >> /Contents 4 0 R /Annots [12 0 R] >>",
    `<< /Length ${contents.length} >>\nstream\n${contents}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>",
    `<< /Type /XObject /Subtype /Image /Width ${imageSize} /Height ${imageSize} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 25 >>\nstream\nff000000ff000000ffffffff>\nendstream`,
    "<< /Type /Outlines /First 10 0 R /Last 10 0 R /Count 1 >>",
    "<< /Parent 9 0 R /Title (Le verger) /Dest [3 0 R /XYZ 56 748 null] >>",
    "<< /Title (Chroniques du jardin) >>",
    `<< /Type /Annot /Subtype /Link /Rect [56 534 175 555] /Dest [${destination}] >>`,
    ...pages,
  ];
  return serializePdf(objects);
}

function serializePdf(objects: readonly string[]) {
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 11 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return encode(pdf);
}

export function fixtureTaggedPdf() {
  const contents = [
    "/H << /MCID 0 >> BDC BT /F1 14 Tf 50 750 Td (Le jardin & la lune) Tj ET EMC",
    "/H2 << /MCID 1 >> BDC BT /F1 14 Tf 50 720 Td (Le verger) Tj ET EMC",
    "/P << /MCID 2 >> BDC BT /F1 12 Tf 50 670 Td (Ligne longue) Tj 0 -19 Td (toujours ensemble.) Tj ET EMC",
    "/BlockQuote << /MCID 3 >> BDC BT /F1 12 Tf 50 640 Td (Une citation.) Tj ET EMC",
    "/Caption << /MCID 4 >> BDC BT /F1 12 Tf 50 610 Td (Legende du verger.) Tj ET EMC",
    "/Table << /MCID 5 >> BDC BT /F1 12 Tf 50 580 Td (Cellule alpha.) Tj ET EMC",
  ].join("\n");
  return serializePdf([
    "<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 6 0 R /MarkInfo << /Marked true >> /Dests << /verger [3 0 R /Fit] >> >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /StructParents 0 /Annots [14 0 R 15 0 R 16 0 R] >>",
    `<< /Length ${contents.length} >>\nstream\n${contents}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /StructTreeRoot /K [7 0 R 8 0 R 9 0 R 10 0 R 12 0 R 13 0 R] /ParentTree 17 0 R >>",
    "<< /Type /StructElem /S /H /P 6 0 R /Pg 3 0 R /K 0 >>",
    "<< /Type /StructElem /S /H2 /P 6 0 R /Pg 3 0 R /K 1 >>",
    "<< /Type /StructElem /S /P /P 6 0 R /Pg 3 0 R /K 2 >>",
    "<< /Type /StructElem /S /BlockQuote /P 6 0 R /Pg 3 0 R /K 3 >>",
    "<< /Creator (Fixture synthetique) >>",
    "<< /Type /StructElem /S /Caption /P 6 0 R /Pg 3 0 R /K 4 >>",
    "<< /Type /StructElem /S /Table /P 6 0 R /Pg 3 0 R /K 5 >>",
    "<< /Type /Annot /Subtype /Link /Rect [48 598 180 625] /A << /S /URI /URI (https://example.test/illustration) >> >>",
    "<< /Type /Annot /Subtype /Link /Rect [48 565 180 590] /Dest /verger >>",
    "<< /Type /Annot /Subtype /Text /Rect [150 520 175 550] /Contents (Annotation sans lien) >>",
    "<< /Nums [0 [7 0 R 8 0 R 9 0 R 10 0 R 12 0 R 13 0 R]] >>",
  ]);
}
