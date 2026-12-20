import { expect, it } from "vitest";
import { isDemoOrigin } from "../src/demo-origin";

it.each([
  "https://demo.blacture.blavy.eu",
  "https://blacture-demo.pages.dev",
  "http://127.0.0.1:4173",
  "http://localhost:5173",
])("autorise la démo sur %s", (origin) => {
  expect(isDemoOrigin(new URL(origin))).toBe(true);
});

it.each([
  "https://blacture.blavy.eu",
  "https://blacture.pages.dev",
  "http://demo.blacture.blavy.eu",
  "https://blacture.blavy.eu/?demo",
  "https://other.invalid",
])("bloque la démo avant toute initialisation sur %s", (origin) => {
  expect(isDemoOrigin(new URL(origin))).toBe(false);
});
