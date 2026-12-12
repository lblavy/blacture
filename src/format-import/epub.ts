import {
  DOMParser,
  XMLSerializer,
  type Document,
  type DocumentFragment,
  type Element,
  type Node,
} from "@xmldom/xmldom";
import { unzipSync, type Unzipped } from "fflate";
import {
  isRasterMime,
  maxImageBytes,
  readRaster,
  validateRasterBytes,
} from "../import/raster";
import { FormatImportError, type ConvertedPublication } from "./publication";

const mebibyte = 1024 * 1024;
const maxEpubBytes = 64 * mebibyte;
const maxMarkupBytes = 12 * mebibyte;
const maxEntries = 8192;
const maxOutputCharacters = 72 * mebibyte;
const maxTreeDepth = 128;
const xhtmlMime = "application/xhtml+xml";
const epubNamespace = "http://www.idpf.org/2007/ops";
const xlinkNamespace = "http://www.w3.org/1999/xlink";
const xhtmlNamespace = "http://www.w3.org/1999/xhtml";
const xmlNamespace = "http://www.w3.org/XML/1998/namespace";
const fixedLayout = "rendition:layout-pre-paginated";
const adaptiveLayout = "rendition:layout-reflowable";
const chapterError =
  "Un chapitre de cet EPUB est manquant ou illisible. Essaie une autre copie du fichier.";
const archiveError =
  "Le fichier EPUB est illisible ou incomplet. Essaie une autre copie du fichier.";
const sizeError =
  "Cet EPUB dépasse la taille que Blacture peut traiter sur cet appareil. Essaie un fichier plus léger.";

type Warning = NonNullable<ConvertedPublication["warnings"]>[number];

interface ManifestEntry {
  path: string;
  mime: string;
  properties: string[];
}

interface PublicationReference {
  path: string;
  id: string;
}

interface TocEntry extends PublicationReference {
  level: number;
  label: string;
}

interface Chapter {
  doc: Document;
  body: Element;
  path: string;
  prefix: string;
  anchors: Map<string, Element>;
}

export async function convertEpub(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<ConvertedPublication> {
  try {
    const files = openArchive(bytes);
    rejectProtection(files);
    const packagePath = findPackage(files);
    const packageDoc = readXml(files[packagePath], archiveError);
    const version = packageDoc.documentElement?.getAttribute("version") ?? "";
    if (!/^[23](?:\.\d+)?$/u.test(version))
      throw new FormatImportError(
        "Cette version du format EPUB est incompatible. Essaie un EPUB 2 ou EPUB 3.",
      );
    const manifest = readManifest(packageDoc, packagePath);
    const { chapters, tocId } = readSpine(files, packageDoc, manifest);
    const warnings = new Set<Warning>();
    const toc = readToc(files, manifest, tocId, version, warnings);
    const html = buildPublication(files, chapters, toc, manifest, warnings);
    const title = descendants(packageDoc, "title")
      .find((item) => item.namespaceURI === "http://purl.org/dc/elements/1.1/")
      ?.textContent?.trim();
    return { ...(title ? { title } : {}), html, warnings: [...warnings] };
  } catch (error) {
    if (error instanceof FormatImportError) throw error;
    throw new FormatImportError(archiveError);
  }
}

function openArchive(bytes: Uint8Array<ArrayBuffer>): Unzipped {
  if (bytes.length > maxEpubBytes) throw new FormatImportError(sizeError);
  const names = new Set<string>();
  let declaredSize = 0;
  let markupSize = 0;
  const files = unzipSync(bytes, {
    filter({ name, originalSize, compression, size }) {
      if (names.has(name) || !archiveEntry(name))
        throw new FormatImportError(archiveError);
      if (compression === 0 && size !== originalSize)
        throw new FormatImportError(archiveError);
      names.add(name);
      declaredSize += originalSize;
      if (markupEntry(name)) markupSize += originalSize;
      if (
        names.size > maxEntries ||
        originalSize > maxImageBytes ||
        declaredSize > maxEpubBytes ||
        markupSize > maxMarkupBytes
      )
        throw new FormatImportError(sizeError);
      return !name.endsWith("/");
    },
  });
  if (decodeXml(files["mimetype"]).trim() !== "application/epub+zip")
    throw new FormatImportError(archiveError);
  return files;
}

function archiveEntry(name: string) {
  const parts = name.replace(/\/$/u, "").split("/");
  return parts.every(
    (part) => part && part !== "." && part !== ".." && !/[\\:\0]/u.test(part),
  );
}

function markupEntry(name: string) {
  return /\.(?:xml|opf|ncx|xhtml|html|htm)$/iu.test(name);
}

function decodeXml(bytes: Uint8Array | undefined) {
  if (!bytes) return "";
  if (bytes.length > maxMarkupBytes) throw new FormatImportError(sizeError);
  const utf16 =
    (bytes[0] === 255 && bytes[1] === 254) ||
    (bytes[0] === 254 && bytes[1] === 255);
  if (utf16)
    return new TextDecoder(bytes[0] === 255 ? "utf-16le" : "utf-16be", {
      fatal: true,
    }).decode(bytes);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function readXml(
  bytes: Uint8Array | undefined,
  message: string,
  mime = "application/xml",
) {
  try {
    const source = decodeXml(bytes);
    if (!source || /<!ENTITY\s/iu.test(source))
      throw new FormatImportError(message);
    const parser = new DOMParser({
      onError(level) {
        if (level !== "warning") throw new FormatImportError(message);
      },
    });
    const doc = parser.parseFromString(source, mime);
    checkDepth(doc);
    return doc;
  } catch (error) {
    if (error instanceof FormatImportError) throw error;
    throw new FormatImportError(message);
  }
}

function checkDepth(root: Node) {
  const stack: { node: Node; depth: number }[] = [{ node: root, depth: 0 }];
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (depth > maxTreeDepth) throw new FormatImportError(archiveError);
    for (const child of children(node))
      stack.push({ node: child, depth: depth + 1 });
  }
}

function children(node: Node | undefined, name?: string): Element[] {
  const elements: Element[] = [];
  for (let child = node?.firstChild; child; child = child.nextSibling) {
    if (child.nodeType !== 1) continue;
    const element = child as Element;
    if (!name || element.localName === name) elements.push(element);
  }
  return elements;
}

function descendants(doc: Document | Element, name: string) {
  return Array.from(doc.getElementsByTagNameNS("*", name));
}

function attr(element: Element | undefined | null, name: string) {
  return element?.getAttribute(name) ?? "";
}

function tokens(value: string) {
  return value.trim().split(/\s+/u);
}

function rejectProtection(files: Unzipped) {
  const encryption = files["META-INF/encryption.xml"];
  if (!encryption) return;
  const message = "Cet EPUB est protégé. Importe une version sans DRM.";
  const entries = descendants(readXml(encryption, message), "EncryptedData");
  if (!entries.length || entries.some((entry) => !obfuscatedFont(entry)))
    throw new FormatImportError(message);
}

function obfuscatedFont(entry: Element) {
  const algorithm = descendants(entry, "EncryptionMethod")[0]?.getAttribute(
    "Algorithm",
  );
  const target =
    descendants(entry, "CipherReference")[0]?.getAttribute("URI") ?? "";
  return (
    (algorithm === "http://www.idpf.org/2008/embedding" ||
      algorithm === "http://ns.adobe.com/pdf/enc#RC") &&
    /\.(?:otf|ttf|woff2?)$/iu.test(target)
  );
}

function findPackage(files: Unzipped) {
  const container = readXml(files["META-INF/container.xml"], archiveError);
  const rootfile = descendants(container, "rootfile").find(
    (entry) =>
      entry.getAttribute("media-type") === "application/oebps-package+xml",
  );
  const path = rootfile?.getAttribute("full-path");
  if (!path || !files[path]) throw new FormatImportError(archiveError);
  return path;
}

function readManifest(doc: Document, packagePath: string) {
  const manifest = new Map<string, ManifestEntry>();
  for (const item of children(descendants(doc, "manifest")[0], "item")) {
    const id = attr(item, "id");
    const path = localReference(attr(item, "href"), packagePath)?.path;
    if (id && path)
      manifest.set(id, {
        path,
        mime: attr(item, "media-type"),
        properties: tokens(attr(item, "properties")),
      });
  }
  return manifest;
}

function localReference(
  href: string,
  base: string,
): PublicationReference | undefined {
  const [path = "", ...fragments] = href.trim().split("#");
  if (/^(?:\/|[a-z][a-z\d+.-]*:)|[\\?]/iu.test(path)) return;
  try {
    const resolved = path ? resolveLocalPath(path, base) : base;
    if (!resolved) return;
    return {
      path: resolved,
      id: decodeURIComponent(fragments.join("#")).normalize("NFC"),
    };
  } catch {
    return;
  }
}

function resolveLocalPath(path: string, base: string) {
  const parts = base.split("/").slice(0, -1);
  for (const encoded of path.split("/")) {
    const part = decodeURIComponent(encoded);
    if (part === "..") {
      if (!parts.pop()) return;
    } else if (part && part !== ".") {
      if (!archiveEntry(part) || part.includes("/")) return;
      parts.push(part);
    }
  }
  return parts.join("/");
}

function readSpine(
  files: Unzipped,
  doc: Document,
  manifest: ReadonlyMap<string, ManifestEntry>,
) {
  const spine = descendants(doc, "spine")[0];
  const refs = children(spine, "itemref");
  if (!refs.length) throw new FormatImportError(chapterError);
  if (refs.length > maxEntries) throw new FormatImportError(sizeError);
  const fixed = descendants(doc, "meta").some(fixedMetadata);
  let markupSize = 0;
  const sections = refs.map((item) => {
    const properties = tokens(attr(item, "properties"));
    if (
      properties.includes(fixedLayout) ||
      (fixed && !properties.includes(adaptiveLayout))
    )
      throw new FormatImportError(
        "Cet EPUB a une mise en page fixe. Essaie une version EPUB à texte adaptable.",
      );
    const entry = manifest.get(attr(item, "idref"));
    if (entry?.mime !== xhtmlMime) throw new FormatImportError(chapterError);
    const bytes = files[entry.path];
    if (!bytes) throw new FormatImportError(chapterError);
    markupSize += bytes.byteLength;
    if (markupSize > maxMarkupBytes) throw new FormatImportError(sizeError);
    return { path: entry.path, bytes };
  });
  const chapters = sections.map(({ path, bytes }, index) => {
    const chapter = readXml(bytes, chapterError, xhtmlMime);
    const body = descendants(chapter, "body")[0];
    if (!body) throw new FormatImportError(chapterError);
    return {
      doc: chapter,
      body,
      path,
      prefix: `epub-${index + 1}`,
      anchors: chapterAnchors(body),
    };
  });
  return { chapters, tocId: spine?.getAttribute("toc") ?? "" };
}

function fixedMetadata(meta: Element) {
  const rendition =
    meta.getAttribute("property") === "rendition:layout" &&
    meta.textContent?.trim() === "pre-paginated";
  const legacy =
    meta.getAttribute("name") === "fixed-layout" &&
    meta.getAttribute("content") === "true";
  return rendition || legacy;
}

function chapterAnchors(body: Element) {
  const anchors = new Map<string, Element>();
  for (const element of [body, ...descendants(body, "*")]) {
    const id = anchorName(element);
    if (id && !anchors.has(id)) anchors.set(id, element);
  }
  return anchors;
}

function readToc(
  files: Unzipped,
  manifest: ReadonlyMap<string, ManifestEntry>,
  tocId: string,
  version: string,
  warnings: Set<Warning>,
) {
  const nav = [...manifest.values()].find((item) =>
    item.properties.includes("nav"),
  );
  const ncx =
    manifest.get(tocId) ??
    [...manifest.values()].find(
      (item) => item.mime === "application/x-dtbncx+xml",
    );
  const preferred = version.startsWith("2") ? ncx : (nav ?? ncx);
  if (!preferred) return [];
  try {
    const doc = readXml(
      files[preferred.path],
      "Le sommaire de l’EPUB est illisible.",
      preferred === nav ? xhtmlMime : "application/xml",
    );
    return preferred === nav
      ? navToc(doc, preferred.path, warnings)
      : ncxToc(doc, preferred.path, warnings);
  } catch {
    warnings.add("simplified-structure");
    return [];
  }
}

function navToc(doc: Document, path: string, warnings: Set<Warning>) {
  const nav = descendants(doc, "nav").find((element) =>
    tokens(epubType(element)).includes("toc"),
  );
  const entries: TocEntry[] = [];
  function visit(list: Element | undefined, level: number) {
    for (const item of children(list, "li")) {
      const link = children(item, "a")[0];
      recordToc(
        entries,
        localReference(link?.getAttribute("href") ?? "", path),
        link?.textContent,
        level,
        warnings,
      );
      visit(children(item, "ol")[0], level + 1);
    }
  }
  visit(children(nav, "ol")[0], 1);
  return entries;
}

function ncxToc(doc: Document, path: string, warnings: Set<Warning>) {
  const entries: TocEntry[] = [];
  function visit(list: Element | undefined, level: number) {
    for (const item of children(list, "navPoint")) {
      const label = children(children(item, "navLabel")[0], "text")[0]
        ?.textContent;
      const reference = children(item, "content")[0]?.getAttribute("src") ?? "";
      recordToc(
        entries,
        localReference(reference, path),
        label,
        level,
        warnings,
      );
      visit(item, level + 1);
    }
  }
  visit(descendants(doc, "navMap")[0], 1);
  return entries;
}

function recordToc(
  entries: TocEntry[],
  ref: PublicationReference | undefined,
  title: string | null | undefined,
  level: number,
  warnings: Set<Warning>,
) {
  const label = normalizedText(title);
  if (!ref || !label) {
    warnings.add("simplified-structure");
    return;
  }
  if (level > 6) warnings.add("simplified-structure");
  entries.push({ ...ref, label, level: Math.min(level, 6) });
}

function normalizedText(text: string | null | undefined) {
  return text?.trim().replace(/\s+/gu, " ") ?? "";
}

function epubType(element: Element) {
  return (
    element.getAttributeNS(epubNamespace, "type") || attr(element, "epub:type")
  );
}

function buildPublication(
  files: Unzipped,
  chapters: Chapter[],
  toc: TocEntry[],
  manifest: ReadonlyMap<string, ManifestEntry>,
  warnings: Set<Warning>,
) {
  const byPath = new Map<string, Chapter>();
  for (const chapter of chapters)
    if (!byPath.has(chapter.path)) byPath.set(chapter.path, chapter);
  const byChapter = groupToc(toc, byPath, warnings);
  const images = epubImages(files, manifest, warnings);
  const pieces: string[] = [];
  let length = 0;
  for (const chapter of chapters) {
    prepareChapter(
      chapter,
      byPath,
      byChapter.get(chapter) ?? [],
      images,
      warnings,
    );
    const html = serializeChapter(chapter);
    length += html.length;
    if (length > maxOutputCharacters) throw new FormatImportError(sizeError);
    pieces.push(html);
  }
  return pieces.join("\n");
}

function groupToc(
  toc: TocEntry[],
  byPath: ReadonlyMap<string, Chapter>,
  warnings: Set<Warning>,
) {
  const grouped = new Map<Chapter, TocEntry[]>();
  for (const entry of toc) {
    const chapter = byPath.get(entry.path);
    if (!chapter || (entry.id && !chapter.anchors.has(entry.id))) {
      warnings.add("simplified-structure");
      continue;
    }
    const existing = grouped.get(chapter) ?? [];
    if (!existing.some(({ id }) => id === entry.id)) existing.push(entry);
    grouped.set(chapter, existing);
  }
  return grouped;
}

function prepareChapter(
  chapter: Chapter,
  byPath: ReadonlyMap<string, Chapter>,
  toc: TocEntry[],
  images: ReturnType<typeof epubImages>,
  warnings: Set<Warning>,
) {
  addTocHeadings(chapter, toc);
  const elements = [chapter.body, ...descendants(chapter.body, "*")];
  for (const element of elements) scopeAnchor(chapter, element);
  for (const element of elements) {
    markFootnotes(element);
    if (element.localName === "a")
      rewriteLink(chapter, element, byPath, warnings);
    if (element.localName === "img") images.inline(chapter, element);
    if (element.localName === "svg") images.inlineCover(chapter, element);
  }
}

function addTocHeadings(chapter: Chapter, toc: TocEntry[]) {
  const targeted = new Set(toc.map(({ id }) => chapter.anchors.get(id)));
  for (const entry of toc) {
    const target = chapter.anchors.get(entry.id) ?? chapter.body;
    const heading = tocHeading(target, entry.label, targeted);
    if (heading) {
      retagHeading(chapter, heading, entry.level);
    } else {
      const inserted = chapter.doc.createElementNS(
        xhtmlNamespace,
        `h${entry.level}`,
      );
      inserted.appendChild(chapter.doc.createTextNode(entry.label));
      if (target === chapter.body)
        target.insertBefore(inserted, target.firstChild);
      else insertAtBlock(target, inserted);
    }
  }
}

function isHeading(
  node: Node | null,
): node is Element & { localName: `h${1 | 2 | 3 | 4 | 5 | 6}` } {
  return (
    node?.nodeType === 1 && /^h[1-6]$/u.test((node as Element).localName ?? "")
  );
}

function tocHeading(
  target: Element,
  label: string,
  targeted: ReadonlySet<Element | undefined>,
) {
  if (isHeading(target)) return target;
  if (isHeading(target.parentNode)) return target.parentNode;
  return descendants(target, "*").find(
    (node) =>
      isHeading(node) &&
      !targeted.has(node) &&
      normalizedText(node.textContent) === label,
  );
}

function retagHeading(chapter: Chapter, heading: Element, level: number) {
  const tag = `h${level}`;
  if (heading.localName === tag) return;
  const replacement = chapter.doc.createElementNS(xhtmlNamespace, tag);
  for (const attribute of Array.from(heading.attributes))
    replacement.setAttributeNS(
      attribute.namespaceURI,
      attribute.name,
      attribute.value,
    );
  while (heading.firstChild) replacement.appendChild(heading.firstChild);
  heading.parentNode?.replaceChild(replacement, heading);
  const id = anchorName(heading);
  if (chapter.anchors.get(id) === heading) chapter.anchors.set(id, replacement);
}

function insertAtBlock(target: Element, heading: Element) {
  let node: Node = target;
  while (
    node.parentNode?.nodeType === 1 &&
    !/^(?:body|article|section|div)$/u.test(
      (node.parentNode as Element).localName ?? "",
    )
  )
    node = node.parentNode;
  node.parentNode?.insertBefore(heading, node);
}

function scopedId(chapter: Chapter, id: string) {
  return id ? `${chapter.prefix}-${encodeURIComponent(id)}` : chapter.prefix;
}

function anchorName(element: Element) {
  const legacy = element.localName === "a" ? attr(element, "name") : "";
  return (attr(element, "id") || legacy).normalize("NFC");
}

function scopeAnchor(chapter: Chapter, element: Element) {
  const rawId = anchorName(element);
  if (element.localName === "a") element.removeAttribute("name");
  if (rawId) {
    if (chapter.anchors.get(rawId) === element)
      element.setAttribute("id", scopedId(chapter, rawId));
    else element.removeAttribute("id");
  }
  for (const attribute of ["aria-labelledby", "aria-describedby"]) {
    const targetIds = tokens(attr(element, attribute))
      .map((id) => id.normalize("NFC"))
      .filter((id) => chapter.anchors.has(id));
    if (targetIds.length)
      element.setAttribute(
        attribute,
        targetIds.map((id) => scopedId(chapter, id)).join(" "),
      );
  }
  const lang = element.getAttributeNS(xmlNamespace, "lang");
  if (lang && !element.hasAttribute("lang")) element.setAttribute("lang", lang);
}

function markFootnotes(node: Element) {
  const types = tokens(epubType(node));
  if (types.includes("noteref") && node.localName === "a")
    node.setAttribute("data-footnote-ref", "");
  if (types.includes("footnote")) node.setAttribute("role", "doc-footnote");
  if (types.includes("endnotes") && node.localName === "section")
    node.setAttribute("data-footnotes", "");
}

function rewriteLink(
  chapter: Chapter,
  link: Element,
  byPath: ReadonlyMap<string, Chapter>,
  warnings: Set<Warning>,
) {
  const href = attr(link, "href").trim();
  if (!href || /^(?:https?:|mailto:)/iu.test(href)) return;
  const ref = localReference(href, chapter.path);
  const destination = ref && linkDestination(ref, chapter, byPath);
  if (destination) {
    link.setAttribute("href", `#${destination}`);
  } else {
    link.removeAttribute("href");
    warnings.add("incomplete-content");
  }
}

function linkDestination(
  ref: PublicationReference,
  chapter: Chapter,
  byPath: ReadonlyMap<string, Chapter>,
): string | undefined {
  const target = ref.path === chapter.path ? chapter : byPath.get(ref.path);
  return target && (!ref.id || target.anchors.has(ref.id))
    ? scopedId(target, ref.id)
    : undefined;
}

function serializeChapter(chapter: Chapter) {
  const content = readingBlocks(chapter.doc, chapter.body);
  const root = chapter.doc.documentElement;
  if (root) preserveLanguage(content, root);
  attachAnchor(chapter.doc, content, chapter.prefix);
  return new XMLSerializer().serializeToString(content);
}

const flowContainer = /^(?:article|div|section)$/u;
const readingBlock =
  /^(?:article|blockquote|div|dl|figure|h[1-6]|hr|img|ol|p|pre|section|table|ul)$/u;

function readingBlocks(doc: Document, container: Element): DocumentFragment {
  const content = doc.createDocumentFragment();
  for (const child of Array.from(container.childNodes)) {
    content.appendChild(
      flattenContainer(child) ? readingBlocks(doc, child) : child,
    );
  }
  preserveLanguage(content, container);
  attachAnchor(doc, content, attr(container, "id"));
  return content;
}

function flattenContainer(node: Node): node is Element {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return (
    flowContainer.test(element.localName ?? "") &&
    !element.hasAttribute("style") &&
    !element.hasAttribute("role") &&
    !element.hasAttribute("data-footnotes") &&
    children(element).some((child) => readingBlock.test(child.localName ?? ""))
  );
}

function preserveLanguage(content: DocumentFragment, origin: Element) {
  const language =
    attr(origin, "lang") || origin.getAttributeNS(xmlNamespace, "lang");
  const direction = attr(origin, "dir");
  if (!language && !direction) return;
  for (const child of children(content)) {
    if (language && !child.hasAttribute("lang"))
      child.setAttribute("lang", language);
    if (direction && !child.hasAttribute("dir"))
      child.setAttribute("dir", direction);
  }
}

function attachAnchor(doc: Document, content: DocumentFragment, id: string) {
  if (!id) return;
  const first = children(content)[0];
  if (first && !first.hasAttribute("id")) {
    first.setAttribute("id", id);
    return;
  }
  const marker = doc.createElementNS(xhtmlNamespace, "span");
  marker.setAttribute("id", id);
  if (
    first &&
    /^(?:article|div|h[1-6]|p|section)$/u.test(first.localName ?? "")
  )
    first.insertBefore(marker, first.firstChild);
  else content.insertBefore(marker, content.firstChild);
}

function epubImages(
  files: Unzipped,
  manifest: ReadonlyMap<string, ManifestEntry>,
  warnings: Set<Warning>,
) {
  const media = new Map(
    [...manifest.values()].map(({ path, mime }) => [path, mime]),
  );
  const cached = new Map<string, string>();
  let encodedSize = 0;

  function imageSource(src: string, path: string) {
    if (src.startsWith("data:")) return readRaster(src) ? src : undefined;
    const ref = localReference(src, path);
    if (!ref) return;
    const existing = cached.get(ref.path);
    if (existing) return existing;
    const mime = media.get(ref.path);
    const bytes = files[ref.path];
    if (!isRasterMime(mime) || !bytes || !validateRasterBytes(mime, bytes))
      return;
    const encoded = `data:${mime};base64,${encodeBase64(bytes)}`;
    cached.set(ref.path, encoded);
    return encoded;
  }

  function inline(chapter: Chapter, image: Element) {
    const encoded = imageSource(attr(image, "src"), chapter.path);
    if (encoded) {
      encodedSize += encoded.length;
      if (encodedSize > maxOutputCharacters)
        throw new FormatImportError(sizeError);
      image.setAttribute("src", encoded);
    } else {
      const alternative = chapter.doc.createElementNS(xhtmlNamespace, "span");
      const id = image.getAttribute("id");
      if (id) alternative.setAttribute("id", id);
      alternative.appendChild(chapter.doc.createTextNode(attr(image, "alt")));
      image.parentNode?.replaceChild(alternative, image);
      warnings.add("incomplete-content");
    }
  }

  function inlineCover(chapter: Chapter, svg: Element) {
    const parts = children(svg).filter(
      (child) => child.localName !== "title" && child.localName !== "desc",
    );
    const only = parts[0];
    if (parts.length !== 1 || only?.localName !== "image") return;
    const src =
      only.getAttributeNS(xlinkNamespace, "href") || attr(only, "href");
    const replacement = chapter.doc.createElementNS(xhtmlNamespace, "img");
    replacement.setAttribute("src", src);
    replacement.setAttribute(
      "alt",
      children(svg, "title")[0]?.textContent ?? "",
    );
    const id = svg.getAttribute("id") || only.getAttribute("id");
    if (id) replacement.setAttribute("id", id);
    svg.parentNode?.replaceChild(replacement, svg);
    inline(chapter, replacement);
  }

  return { inline, inlineCover };
}

function encodeBase64(bytes: Uint8Array) {
  const pieces: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 24_576)
    pieces.push(
      btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24_576))),
    );
  return pieces.join("");
}
