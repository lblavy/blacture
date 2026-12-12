import type { PublicationFormat } from "../format-import/publication";
import type { ImportFeedback } from "../import-job";
import type { ImportDiagnostic } from "./types";

const messages = new Map([
  [
    "simplified-structure",
    { single: "Une partie de la structure du document a été simplifiée." },
  ],
  [
    "incomplete-content",
    {
      single:
        "La conversion n’a pas pu restituer tout le contenu. Compare le résultat avec le fichier d’origine.",
    },
  ],
  [
    "duplicate-anchor",
    {
      single: "Un identifiant de renvoi est utilisé plusieurs fois.",
      plural: "identifiants de renvoi sont utilisés plusieurs fois.",
      action: "Donnez à chaque cible un identifiant unique dans le Markdown.",
    },
  ],
  [
    "unresolved-anchor",
    {
      single: "Un renvoi ne fonctionne pas.",
      plural: "renvois ne fonctionnent pas.",
      action: "Vérifiez les identifiants des cibles dans le Markdown.",
    },
  ],
  [
    "empty-document",
    {
      single: "Le document ne contient aucun passage à lire.",
      action: "Vérifiez le contenu du fichier Markdown.",
    },
  ],
  [
    "missing-resource",
    {
      single: "Une image manque ou son format est incompatible.",
      plural: "images manquent ou ont un format incompatible.",
      action: "Intégrez les images au Markdown au format PNG, JPEG ou WebP.",
    },
  ],
  [
    "unsupported-link",
    {
      single: "Un lien ne fonctionne pas.",
      plural: "liens ne fonctionnent pas.",
      action:
        "Utilisez une adresse web complète ou un renvoi interne dans le Markdown.",
    },
  ],
  [
    "unmatched-container-marker",
    {
      single: "Un marqueur d’encadré apparaît dans le texte.",
      plural: "marqueurs d’encadré apparaissent dans le texte.",
      action:
        "Vérifiez que chaque encadré Markdown a une ouverture et une fermeture.",
    },
  ],
  [
    "unsupported-container-marker",
    {
      single: "Un encadré apparaît avec ses marqueurs de mise en forme.",
      plural: "encadrés apparaissent avec leurs marqueurs de mise en forme.",
      action: "Vérifiez la syntaxe des encadrés dans le Markdown.",
    },
  ],
  [
    "removed-embedded-content",
    {
      single: "Un contenu intégré ne peut pas être affiché.",
      plural: "contenus intégrés ne peuvent pas être affichés.",
      action:
        "Utilisez du texte ou une image intégrée pour rendre ce contenu lisible.",
    },
  ],
]);

function describeDiagnostic(
  diagnostic: ImportDiagnostic,
  lines?: ImportFeedback["lines"],
  format?: PublicationFormat,
) {
  const { code, severity, count } = diagnostic;
  const description = messages.get(code);
  if (!description)
    return severity === "error"
      ? "Le fichier contient un élément qui empêche l’import. Vérifiez le fichier source."
      : undefined;
  const message =
    count > 1 && description.plural
      ? `${count} ${description.plural}`
      : description.single;
  const line = lines?.[code];
  const location =
    line === undefined ? undefined : diagnosticLocation(line, count);
  const action = diagnosticAction(description.action, format);
  return [message, location, action].filter(Boolean).join(" ");
}

function diagnosticAction(
  action: string | undefined,
  format?: PublicationFormat,
) {
  if (format && format !== "Markdown" && action?.includes("Markdown"))
    return "Vérifie le fichier d’origine ou essaie une autre édition.";
  return action;
}

function diagnosticLocation(line: number, count: number) {
  return count > 1
    ? `Premier repère à la ligne ${line} du Markdown.`
    : `À la ligne ${line} du Markdown.`;
}

export function readingFeedback(
  diagnostics: readonly ImportDiagnostic[],
  feedback?: ImportFeedback,
  format?: PublicationFormat,
) {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const diagnostic of withReadingLosses(diagnostics, feedback?.losses)) {
    const message = describeDiagnostic(diagnostic, feedback?.lines, format);
    if (message)
      (diagnostic.severity === "error" ? errors : warnings).push(message);
  }
  return { errors, warnings };
}

function withReadingLosses(
  diagnostics: readonly ImportDiagnostic[],
  losses: ImportFeedback["losses"] = {},
): ImportDiagnostic[] {
  const pending = new Map(Object.entries(losses));
  const merged = diagnostics.map((diagnostic) => {
    if (diagnostic.severity === "error") return diagnostic;
    const extra = pending.get(diagnostic.code);
    pending.delete(diagnostic.code);
    return extra
      ? { ...diagnostic, count: diagnostic.count + extra }
      : diagnostic;
  });
  for (const [code, count] of pending)
    merged.push({ code, count, severity: "warning" });
  return merged;
}
