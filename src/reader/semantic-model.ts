import { Tokenizer } from "@huggingface/tokenizers";
import {
  modelAssets,
  modelDirectory,
  modelRevision,
} from "./semantic-model-manifest";

const dimensions = 128;
const vocabularySize = 105879;
const tokenLimit = 512;
// Change this suffix when passage extraction, normalization or anchoring changes.
const modelVersion = `static-multilingual-int8-${modelRevision}:passages-v1`;

interface TensorHeader {
  dtype: string;
  shape: number[];
  data_offsets: number[];
}

function embeddingHeader(bytes: ArrayBuffer) {
  if (bytes.byteLength < 8) throw new Error("Modèle incomplet.");
  const length = Number(new DataView(bytes).getBigUint64(0, true));
  if (length <= 0 || length > Math.min(bytes.byteLength - 8, 4096))
    throw new Error("En-tête de modèle invalide.");
  const header = JSON.parse(
    new TextDecoder().decode(new Uint8Array(bytes, 8, length)),
  ) as { embeddings?: TensorHeader };
  return { tensor: header.embeddings, offset: 8 + length };
}

export function decodeEmbeddingMatrix(
  bytes: ArrayBuffer,
  rows: number,
  columns: number,
) {
  const { tensor, offset } = embeddingHeader(bytes);
  const size = rows * columns;
  if (
    JSON.stringify(tensor) !==
      JSON.stringify({
        dtype: "I8",
        shape: [rows, columns],
        data_offsets: [0, size],
      }) ||
    bytes.byteLength !== offset + size
  )
    throw new Error("Dimensions ou contenu du modèle invalides.");
  return new Int8Array(bytes, offset, size);
}

export function meanTokenVector(
  matrix: Int8Array,
  tokens: number[],
  columns = dimensions,
) {
  const vector = new Float32Array(columns);
  for (const token of tokens) {
    const offset = token * columns;
    if (
      !Number.isInteger(token) ||
      offset < 0 ||
      offset + columns > matrix.length
    )
      throw new Error("Jeton hors du vocabulaire du modèle.");
    for (let column = 0; column < columns; column++)
      vector[column]! += matrix[offset + column]!;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm)
    for (let column = 0; column < columns; column++) vector[column]! /= norm;
  return vector;
}

async function verifiedBytes(response: Response, expectedHash: string) {
  if (!response.ok) throw new Error("Modèle sémantique indisponible.");
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== expectedHash)
    throw new Error("Intégrité du modèle sémantique invalide.");
  return bytes;
}

export async function readVerifiedAsset(
  url: string,
  hash: string,
  cache?: Cache,
) {
  const cached = await cache?.match(url).catch(() => undefined);
  if (cached) {
    try {
      return await verifiedBytes(cached, hash);
    } catch {
      await cache?.delete(url).catch(() => {});
    }
  }
  const response = await fetch(url, {
    credentials: "same-origin",
    redirect: "error",
  });
  const bytes = await verifiedBytes(response, hash);
  await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}

async function loadModel() {
  const cache = await globalThis.caches
    ?.open(`blacture-embeddings:${modelRevision}`)
    .catch(() => undefined);
  const url = (file: string) =>
    new URL(
      `${modelDirectory}/${file}?revision=${modelRevision}`,
      document.baseURI,
    ).href;
  const [weights, vocabulary] = await Promise.all([
    readVerifiedAsset(
      url("model.safetensors"),
      modelAssets["model.safetensors"],
      cache,
    ),
    readVerifiedAsset(
      url("tokenizer.json"),
      modelAssets["tokenizer.json"],
      cache,
    ),
  ]);
  const matrix = decodeEmbeddingMatrix(weights, vocabularySize, dimensions);
  const tokenizer = new Tokenizer(
    JSON.parse(new TextDecoder().decode(vocabulary)) as object,
    {},
  );
  return (text: string) =>
    meanTokenVector(
      matrix,
      tokenizer
        .encode(text, { add_special_tokens: false })
        .ids.slice(0, tokenLimit),
    );
}

export function createSemanticEmbedder(load = loadModel) {
  let loading: ReturnType<typeof loadModel> | undefined;
  return {
    version: modelVersion,
    async embed(text: string, signal: AbortSignal) {
      signal.throwIfAborted();
      loading ??= load().catch((error: unknown) => {
        loading = undefined;
        throw error;
      });
      const encode = await waitForModel(loading, signal);
      signal.throwIfAborted();
      return encode(text);
    },
  };
}

async function waitForModel(
  loading: ReturnType<typeof loadModel>,
  signal: AbortSignal,
) {
  let onAbort: () => void = () => {};
  try {
    return await new Promise<Awaited<typeof loading>>((resolve, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      void loading.then(resolve, reject);
      if (signal.aborted) onAbort();
    });
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export const localSemanticEmbedder = createSemanticEmbedder();
