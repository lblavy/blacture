// @vitest-environment node
import { expect, it } from "vitest";
import {
  chromeLaunchOptions,
  combineWindowsFlags,
  verifyDisabledFeatures,
} from "./e2e/chrome-launch";

const required = ["AutofillAiWalletPrivatePasses", "AutofillAmbientAutofill"];

it("keeps Playwright defaults and combines all caller feature flags on Windows", async () => {
  const caller = [
    "--disable-features=TestFeature",
    "--mute-audio",
    "/DISABLE-FEATURES=AutofillAmbientAutofill,OtherFeature",
  ];
  const options = await chromeLaunchOptions("win32", caller);
  const defaultFlag = options.ignoreDefaultArgs?.[0];
  expect(defaultFlag).toMatch(/^--disable-features=.+/u);
  const disabled = options.args.filter((argument) =>
    argument.startsWith("--disable-features="),
  );
  expect(disabled).toHaveLength(1);
  expect(disabled[0]?.split("=")[1]?.split(",")).toEqual([
    ...new Set([
      ...(defaultFlag?.split("=")[1]?.split(",") ?? []),
      "TestFeature",
      "AutofillAmbientAutofill",
      "OtherFeature",
      ...required,
    ]),
  ]);
  expect(options.args).toContain("--mute-audio");
  expect(options.args).toContain("--enable-automation");
  expect(caller).toHaveLength(3);
});

it("leaves non-Windows arguments unchanged and requires all test protections at launch", async () => {
  const caller = ["--disable-features=Example"];
  expect(await chromeLaunchOptions("linux", caller)).toEqual({ args: caller });
  const expected = [...required, "ExistingFeature"];
  const good = [`--disable-features=${expected.join(",")}`];
  expect(() => verifyDisabledFeatures(good, expected)).not.toThrow();
  expect(() =>
    verifyDisabledFeatures([`--disable-features=${required[0]}`], expected),
  ).toThrow();
  expect(() =>
    verifyDisabledFeatures([...good, "--disable-features=Example"], expected),
  ).toThrow();
});

it("keeps protected future defaults and rejects a switch terminator", () => {
  const alreadyProtected = `--disable-features=Example,${required.join(",")}`;
  expect(combineWindowsFlags(alreadyProtected, ["--mute-audio"])).toEqual({
    args: ["--mute-audio", "--enable-automation"],
  });
  expect(() => combineWindowsFlags(alreadyProtected, ["--"])).toThrow(
    "switch parsing",
  );
  expect(() =>
    combineWindowsFlags(alreadyProtected, ["-SINGLE-ARGUMENT=page"]),
  ).toThrow("switch parsing");
});
