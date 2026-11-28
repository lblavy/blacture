import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadFragmentView } from "../src/fragment-preview";
import type { ImportedFragment } from "../src/import";
import { readFragment, readResources } from "../src/storage";

vi.mock("../src/storage", () => ({
  readFragment: vi.fn(),
  readResources: vi.fn(),
}));

const key = "ouvrage-témoin";
const image = { id: "image", bytes: Uint8Array.of(1), mimeType: "image/png" };
const createUrl = vi.fn();
const revokeUrl = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readFragment).mockImplementation(async (_, id) => ({
    id,
    sectionId: "chapitre",
    html: `<p>${id}</p><img data-resource-id="image" alt="Carte"><table><caption>Repères</caption><tr><td>Un</td></tr></table>`,
    resourceIds: ["image"],
    blockIds: [],
  }));
  vi.mocked(readResources).mockResolvedValue([image]);
  createUrl
    .mockReturnValueOnce("blob:first")
    .mockReturnValueOnce("blob:second");
  class TestUrl extends URL {
    static createObjectURL = createUrl;
    static revokeObjectURL = revokeUrl;
  }
  vi.stubGlobal("URL", TestUrl);
});

afterEach(() => vi.unstubAllGlobals());

function legacyFragments(
  openingHtml = '<p data-block-id="opening">::: {.front-matter}</p>',
  closingHtml = '<h1 data-block-id="title">Le verger</h1><p data-block-id="text">Un texte éditorial.</p><p data-block-id="closing">:::</p>',
) {
  const opening: ImportedFragment = {
    id: "opening",
    sectionId: "section-prelude",
    html: openingHtml,
    blockIds: ["opening"],
    resourceIds: [],
  };
  const closing: ImportedFragment = {
    id: "following",
    sectionId: "section-first",
    html: closingHtml,
    blockIds: ["title", "text", "closing"],
    resourceIds: [],
  };
  vi.mocked(readFragment).mockImplementation(async (_, id) =>
    id === opening.id ? opening : closing,
  );
  return { opening, closing };
}

it("masque une paire d’anciens délimiteurs d’ouverture en conservant leurs repères", async () => {
  const fragments = legacyFragments();
  const signal = new AbortController().signal;
  const first = await loadFragmentView(key, "opening", signal, undefined, {
    kind: "opening",
    siblingId: "following",
  });
  const second = await loadFragmentView(key, "following", signal, undefined, {
    kind: "closing",
    siblingId: "opening",
  });
  expect(first.element.dataset.legacyOpening).toBe("true");
  expect(
    first.element.querySelector("[data-block-id=opening][hidden]"),
  ).not.toBeNull();
  expect(
    second.element.querySelector("[data-block-id=closing][hidden]"),
  ).not.toBeNull();
  expect(second.element.querySelector("h1")?.textContent).toBe("Le verger");
  expect(
    second.element.querySelector("[data-block-id=text]:not([hidden])")
      ?.textContent,
  ).toBe("Un texte éditorial.");
  expect(fragments.opening.html).toContain("::: {.front-matter}");
  expect(fragments.closing.html).toContain('data-block-id="closing">:::</p>');
  expect(readResources).not.toHaveBeenCalled();
});

it("garde une fermeture isolée visible si l’ouverture est littérale", async () => {
  legacyFragments('<p data-block-id="opening"><code>::: {.code}</code></p>');
  const signal = new AbortController().signal;
  const view = await loadFragmentView(key, "following", signal, undefined, {
    kind: "closing",
    siblingId: "opening",
  });
  expect(
    view.element.querySelector("[data-block-id=closing]:not([hidden])")
      ?.textContent,
  ).toBe(":::");
});

it("garde le préambule visible si le fragment voisin est indisponible", async () => {
  const fragments = legacyFragments();
  vi.mocked(readFragment)
    .mockResolvedValueOnce(fragments.opening)
    .mockRejectedValueOnce(new Error("Fragment adjacent absent"));
  const signal = new AbortController().signal;
  const view = await loadFragmentView(key, "opening", signal, undefined, {
    kind: "opening",
    siblingId: "following",
  });
  expect(view.element.dataset.legacyOpening).toBeUndefined();
  expect(
    view.element.querySelector("[data-block-id=opening]:not([hidden])")
      ?.textContent,
  ).toBe("::: {.front-matter}");
});

it("laisse un conteneur récemment importé et le code en place sans lire de fragment voisin", async () => {
  legacyFragments(
    '<div class="front-matter" data-block-id="opening"><h1>Le verger</h1><pre><code>::: {.code}\n:::</code></pre></div>',
  );
  const signal = new AbortController().signal;
  const view = await loadFragmentView(key, "opening", signal, undefined, {
    kind: "opening",
    siblingId: "following",
  });
  expect(view.element.dataset.legacyOpening).toBeUndefined();
  expect(
    view.element.querySelector(".front-matter pre code")?.textContent,
  ).toBe("::: {.code}\n:::");
  expect(readFragment).toHaveBeenCalledExactlyOnceWith(key, "opening", signal);
});

it("monte deux fragments indépendants et nettoie seulement la vue retirée", async () => {
  const signal = new AbortController().signal;
  const decorate = vi.fn((fragment: DocumentFragment) => {
    fragment.querySelector("p")!.id = "passage";
  });
  const first = await loadFragmentView(key, "first", signal, decorate);
  const second = await loadFragmentView(key, "second", signal);
  const container = document.createElement("article");
  container.append(first.element, second.element);

  expect(readFragment).toHaveBeenNthCalledWith(1, key, "first", signal);
  expect(readFragment).toHaveBeenNthCalledWith(2, key, "second", signal);
  expect(vi.mocked(readResources).mock.calls).toEqual([
    [key, ["image"], signal],
    [key, ["image"], signal],
  ]);
  expect(first.element.dataset.readerFragment).toBe("first");
  expect(second.element.dataset.readerFragment).toBe("second");
  expect(first.element.querySelector("#passage")?.textContent).toBe("first");
  expect(
    first.element.querySelector('[role="region"]')?.getAttribute("aria-label"),
  ).toBe("Repères");
  expect(second.element.querySelector("img")?.src).toBe("blob:second");

  first.dispose();
  first.dispose();
  expect([...container.children]).toEqual([second.element]);
  expect(revokeUrl.mock.calls).toEqual([["blob:first"]]);
  second.dispose();
  expect(container.children).toHaveLength(0);
  expect(revokeUrl.mock.calls).toEqual([["blob:first"], ["blob:second"]]);
});

it("annule une lecture de ressources en cours sans créer d’URL", async () => {
  const controller = new AbortController();
  let finish: (resources: [typeof image]) => void = () => {};
  vi.mocked(readResources).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = loadFragmentView(key, "first", controller.signal);
  const rejected = expect(pending).rejects.toMatchObject({
    name: "AbortError",
  });
  await vi.waitFor(() => expect(readResources).toHaveBeenCalledOnce());
  controller.abort();
  finish([image]);
  await rejected;
  expect(createUrl).not.toHaveBeenCalled();
});

it("révoque les URL créées si la configuration échoue ou annule la vue", async () => {
  const controller = new AbortController();
  await expect(
    loadFragmentView(key, "first", controller.signal, () => {
      controller.abort();
    }),
  ).rejects.toMatchObject({ name: "AbortError" });
  const reason = new Error("Configuration interrompue");
  await expect(
    loadFragmentView(key, "second", new AbortController().signal, () => {
      throw reason;
    }),
  ).rejects.toBe(reason);
  expect(revokeUrl.mock.calls).toEqual([["blob:first"], ["blob:second"]]);
});
