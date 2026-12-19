import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  modelAssets,
  modelDirectory,
  modelRepository,
  modelRevision,
} from "../src/reader/semantic-model-manifest.ts";

const directory = resolve(import.meta.dirname, "../public", modelDirectory);
await mkdir(directory, { recursive: true });
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
for (const [file, hash] of Object.entries(modelAssets)) {
  const destination = resolve(directory, file);
  const existing = await readFile(destination).catch(() => undefined);
  if (existing && digest(existing) === hash) continue;
  const response = await fetch(
    `https://huggingface.co/${modelRepository}/resolve/${modelRevision}/${file}`,
  );
  if (!response.ok)
    throw new Error(`Impossible de télécharger ${file}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (digest(bytes) !== hash) throw new Error(`Empreinte invalide: ${file}`);
  await writeFile(destination, bytes);
  console.log(`Modèle sémantique: ${file} vérifié.`);
}
await copyFile(
  resolve(
    import.meta.dirname,
    "../node_modules/@huggingface/tokenizers/LICENSE",
  ),
  resolve(directory, "tokenizers-LICENSE"),
);
await writeFile(
  resolve(directory, "THIRD-PARTY-NOTICES.md"),
  "@huggingface/tokenizers 0.2.0 — Hugging Face, Apache-2.0. See tokenizers-LICENSE.\n" +
    "Model provenance and license: README.md and LICENSE in this directory.\n",
);
