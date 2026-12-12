export interface ConvertedPublication {
  title?: string;
  html: string;
  warnings?: ReadonlyArray<"simplified-structure" | "incomplete-content">;
}

export class FormatImportError extends Error {}

export type PublicationFormat = "Markdown" | "EPUB" | "MOBI" | "PDF";

export function publicationFormat(name: string): PublicationFormat | undefined {
  switch (/\.([a-z]+)$/iu.exec(name)?.[1]?.toLowerCase()) {
    case "md":
    case "markdown":
      return "Markdown";
    case "epub":
      return "EPUB";
    case "mobi":
      return "MOBI";
    case "pdf":
      return "PDF";
  }
  return undefined;
}
