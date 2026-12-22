import { expect, it, vi } from "vitest";
import { semanticFocus } from "../src/reader/semantic-focus";

const query = Float32Array.of(3, 0);

function focusTest(text: string, match: string) {
  const controller = new AbortController();
  const embed = vi.fn(async (value: string) =>
    value.includes(match) ? Float32Array.of(1, 0) : Float32Array.of(5, 10),
  );
  const focus = () =>
    semanticFocus(text, query, { version: "test", embed }, controller.signal);
  return { controller, embed, focus };
}

it("choisit par cosinus et conserve les indices UTF-16 des guillemets et des espaces", async () => {
  const sentence = "« Où est donc passé le capitaine ? »";
  const prefix = "⚓🌊 Près du port.\n  ";
  const { focus } = focusTest(
    prefix + sentence + " Une brise se lève.",
    "capitaine",
  );
  expect(await focus()).toEqual({
    start: prefix.length,
    end: prefix.length + sentence.length,
  });
});

it("distingue les phrases asiatiques sans espaces", async () => {
  const text = "甲乙。何處是家？我們到了！";
  const { focus } = focusTest(text, "何處");
  expect(await focus()).toEqual({ start: 3, end: 8 });
});

it("préfère la phrase complète au titre court et à la réplique isolée à égalité", async () => {
  const prefix = "Chapitre III\nOui ! ";
  const body = "Le navire arrive enfin au port.";
  const { focus } = focusTest(prefix + body, "");
  expect(await focus()).toEqual({
    start: prefix.length,
    end: prefix.length + body.length,
  });
});

it("évite le modèle si tout tient en une phrase", async () => {
  const { focus, embed } = focusTest("  Une seule phrase.  ", "");
  expect(await focus()).toEqual({ start: 2, end: 19 });
  expect(embed).not.toHaveBeenCalled();
});

it.each(["", "  \n "])("gère le passage vide %j", async (text) => {
  const { focus, embed } = focusTest(text, "");
  expect(await focus()).toEqual({ start: 0, end: 0 });
  expect(embed).not.toHaveBeenCalled();
});

it.each(["Oh ! ".repeat(160), "un terme ".repeat(90), "𠮷".repeat(421)])(
  "borne les calculs et retrouve la fin sans couper les paires UTF-16",
  async (prefix) => {
    const text = prefix + "Le repère final est ici.";
    const { focus, embed } = focusTest(text, "repère");
    const { start, end } = await focus();
    expect(text.slice(start, end)).toContain("repère final");
    expect(end - start).toBeLessThan(260);
    expect(embed.mock.calls.length).toBeLessThanOrEqual(12);
    for (const [part] of embed.mock.calls)
      expect(part).not.toMatch(/[\ud800-\udfff]/u);
  },
);

it("ignore un vecteur nul face à une correspondance et refuse les dimensions incohérentes", async () => {
  const text = "Au large. Une île se dessine.";
  const { focus, embed } = focusTest(text, "île");
  embed.mockResolvedValueOnce(new Float32Array(2));
  expect(await focus()).toEqual({ start: 10, end: text.length });
  embed.mockResolvedValueOnce(new Float32Array(3));
  await expect(focus()).rejects.toThrow("incompatibles");
});

it("respecte une annulation avant et pendant l’évaluation", async () => {
  const { controller, embed, focus } = focusTest(
    "Le vent se lève. Les feuilles tombent.",
    "",
  );
  embed.mockImplementationOnce(async () => {
    controller.abort();
    return query;
  });
  await expect(focus()).rejects.toMatchObject({ name: "AbortError" });
  await expect(focus()).rejects.toMatchObject({ name: "AbortError" });
  expect(embed).toHaveBeenCalledOnce();
});
