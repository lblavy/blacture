import { createHash, webcrypto } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createSemanticEmbedder,
  decodeEmbeddingMatrix,
  meanTokenVector,
  readVerifiedAsset,
} from "../src/reader/semantic-model";

function weights(values: number[], rows: number, columns: number) {
  const header = new TextEncoder().encode(
    JSON.stringify({
      embeddings: {
        dtype: "I8",
        shape: [rows, columns],
        data_offsets: [0, values.length],
      },
    }),
  );
  const bytes = new ArrayBuffer(8 + header.length + values.length);
  new DataView(bytes).setBigUint64(0, BigInt(header.length), true);
  new Uint8Array(bytes, 8, header.length).set(header);
  new Int8Array(bytes, 8 + header.length).set(values);
  return bytes;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((success, failure) => {
    resolve = success;
    reject = failure;
  });
  return { promise, resolve, reject };
}

describe("local static embeddings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses verified local cache data and repairs an invalid cached asset", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const body = "public model data";
    const hash = createHash("sha256").update(body).digest("hex");
    const cache = {
      match: vi
        .fn()
        .mockResolvedValueOnce(new Response(body))
        .mockResolvedValueOnce(new Response("broken")),
      delete: vi.fn().mockResolvedValue(true),
      put: vi.fn().mockResolvedValue(undefined),
    };
    const fetch = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response(body)));
    vi.stubGlobal("fetch", fetch);
    const url = "https://blacture.example/model";
    expect(
      new TextDecoder().decode(
        await readVerifiedAsset(url, hash, cache as unknown as Cache),
      ),
    ).toBe(body);
    expect(fetch).not.toHaveBeenCalled();
    expect(
      new TextDecoder().decode(
        await readVerifiedAsset(url, hash, cache as unknown as Cache),
      ),
    ).toBe(body);
    expect(cache.delete).toHaveBeenCalledWith(url);
    expect(cache.put).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(url, {
      credentials: "same-origin",
      redirect: "error",
    });
    await expect(readVerifiedAsset(url, "invalid")).rejects.toThrow(
      "Intégrité",
    );
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(readVerifiedAsset(url, hash)).rejects.toThrow("indisponible");
  });
  it("decodes valid int8 weights and normalizes pooled token vectors", () => {
    const matrix = decodeEmbeddingMatrix(weights([3, 0, 0, 4], 2, 2), 2, 2);
    expect([...meanTokenVector(matrix, [0, 1], 2)]).toEqual([
      expect.closeTo(0.6),
      expect.closeTo(0.8),
    ]);
    expect([...meanTokenVector(matrix, [], 2)]).toEqual([0, 0]);
    expect(() => meanTokenVector(matrix, [2], 2)).toThrow();
  });

  it("rejects malformed, truncated or incompatible model assets", () => {
    expect(() => decodeEmbeddingMatrix(new ArrayBuffer(4), 2, 2)).toThrow();
    expect(() => decodeEmbeddingMatrix(weights([1, 2], 1, 2), 2, 2)).toThrow();
    expect(() => decodeEmbeddingMatrix(weights([1, 2], 2, 2), 2, 2)).toThrow();
    expect(() => decodeEmbeddingMatrix(new ArrayBuffer(12), 2, 2)).toThrow();
  });

  it("shares the model load, respects cancellation and retries failures", async () => {
    const encode = vi.fn(() => new Float32Array([1, 0]));
    const load = vi
      .fn<() => Promise<typeof encode>>()
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValue(encode);
    const model = createSemanticEmbedder(load);
    const signal = new AbortController().signal;
    const removed = vi.spyOn(signal, "removeEventListener");
    await expect(model.embed("premier", signal)).rejects.toThrow("unavailable");
    await Promise.all([
      model.embed("premier", signal),
      model.embed("deuxième", signal),
    ]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(encode).toHaveBeenCalledTimes(2);
    expect(removed).toHaveBeenCalledTimes(3);
    const canceled = new AbortController();
    canceled.abort();
    await expect(model.embed("annulé", canceled.signal)).rejects.toThrow();
    expect(encode).toHaveBeenCalledTimes(2);
  });

  it("cancels a waiting embedding immediately while keeping the shared model load", async () => {
    const encode = vi.fn(() => new Float32Array([1, 0]));
    const pending = deferred<typeof encode>();
    const load = vi.fn(() => pending.promise);
    const model = createSemanticEmbedder(load);
    const canceled = new AbortController();
    const removed = vi.spyOn(canceled.signal, "removeEventListener");
    const result = model
      .embed("annulé", canceled.signal)
      .catch((error: unknown) => error);
    canceled.abort();
    try {
      expect(
        await Promise.race([
          result,
          new Promise((resolve) => setTimeout(resolve, 0, "pending")),
        ]),
      ).toBe(canceled.signal.reason);
      expect(removed).toHaveBeenCalledWith("abort", expect.any(Function));
      const next = model.embed("conservé", new AbortController().signal);
      pending.resolve(encode);
      expect(await next).toEqual(new Float32Array([1, 0]));
      expect(load).toHaveBeenCalledOnce();
      expect(encode).toHaveBeenCalledExactlyOnceWith("conservé");
    } finally {
      pending.resolve(encode);
      await result;
    }
  });

  it("can retry a model load that fails after all waiters cancel", async () => {
    const encode = vi.fn(() => new Float32Array([1, 0]));
    const pending = deferred<typeof encode>();
    const load = vi
      .fn<() => Promise<typeof encode>>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(encode);
    const model = createSemanticEmbedder(load);
    const canceled = new AbortController();
    const result = model
      .embed("annulé", canceled.signal)
      .catch((error: unknown) => error);
    canceled.abort();
    try {
      expect(
        await Promise.race([
          result,
          new Promise((resolve) => setTimeout(resolve, 0, "pending")),
        ]),
      ).toBe(canceled.signal.reason);
      pending.reject(new Error("unavailable"));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(await model.embed("repris", new AbortController().signal)).toEqual(
        new Float32Array([1, 0]),
      );
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      pending.resolve(encode);
      await result;
    }
  });

  it("handles cancellation at the beginning of the model load", async () => {
    const controller = new AbortController();
    const encode = vi.fn(() => new Float32Array([1, 0]));
    const load = vi.fn(() => {
      controller.abort();
      return Promise.resolve(encode);
    });
    const model = createSemanticEmbedder(load);
    await expect(model.embed("annulé", controller.signal)).rejects.toBe(
      controller.signal.reason,
    );
    expect(encode).not.toHaveBeenCalled();
    expect(await model.embed("repris", new AbortController().signal)).toEqual(
      new Float32Array([1, 0]),
    );
    expect(load).toHaveBeenCalledOnce();
  });
});
