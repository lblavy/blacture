import { createRequire } from "node:module";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type LaunchOptions,
} from "playwright-core";

const featurePrefix = "--disable-features=";
const featureArgument = /^(?:--?|\/)disable-features(?:=(.*))?$/iu;
const switchTerminator = /^(?:--$|(?:--?|\/)single-argument(?:=|$))/iu;
const automationFlag = "--enable-automation";
const lockoutWorkaround = [
  "AutofillAiWalletPrivatePasses",
  "AutofillAmbientAutofill",
];

type ChromiumDefaults = {
  defaultArgs(
    options: { headless: boolean },
    persistent: boolean,
    profile: string,
  ): Promise<string[]>;
};

function disabledFeatureFlags(args: readonly string[]) {
  return args.filter((arg) => featureArgument.test(arg));
}

function disabledFeatures(args: readonly string[]) {
  return disabledFeatureFlags(args).flatMap((arg) =>
    (featureArgument.exec(arg)?.[1] ?? "")
      .split(",")
      .map((feature) => feature.trim())
      .filter(Boolean),
  );
}

async function readPlaywrightFeatureFlag() {
  // The pinned Playwright exposes no public API for its generated switches.
  // Read only the arguments in memory, without launching a browser.
  const { server } = createRequire(import.meta.url)(
    "playwright-core/lib/coreBundle",
  ) as {
    server: {
      createPlaywright(options: { sdkLanguage: string }): {
        chromium: ChromiumDefaults;
      };
    };
  };
  const playwright = server.createPlaywright({ sdkLanguage: "javascript" });
  const args = await playwright.chromium.defaultArgs(
    { headless: true },
    false,
    "unused-profile",
  );
  const [flag, other] = disabledFeatureFlags(args);
  if (!flag || other)
    throw new Error("Review Chrome launch options after updating Playwright.");
  return flag;
}

let playwrightFeatureFlag: Promise<string> | undefined;

export async function chromeLaunchOptions(
  platform: string,
  args: string[] = [],
) {
  if (platform !== "win32") return { args };
  const defaultFlag = await (playwrightFeatureFlag ??=
    readPlaywrightFeatureFlag());
  return combineWindowsFlags(defaultFlag, args);
}

export function combineWindowsFlags(
  defaultFlag: string,
  args: readonly string[],
) {
  if (args.some((arg) => switchTerminator.test(arg)))
    throw new Error("Chrome test arguments cannot end switch parsing.");
  const features = new Set([
    ...disabledFeatures([defaultFlag, ...args]),
    ...lockoutWorkaround,
  ]);
  const otherArgs = args.filter(
    (arg) => !featureArgument.test(arg) && arg !== automationFlag,
  );
  // Chrome requires this switch for Browser.getBrowserCommandLine.
  otherArgs.push(automationFlag);
  const merged = `${featurePrefix}${[...features].join(",")}`;
  if (merged === defaultFlag) return { args: otherArgs };
  return {
    ignoreDefaultArgs: [defaultFlag],
    args: [...otherArgs, merged],
  };
}

export function verifyDisabledFeatures(
  args: readonly string[],
  expected: readonly string[],
) {
  const effective = disabledFeatures(args);
  if (
    disabledFeatureFlags(args).length !== 1 ||
    expected.some((feature) => !effective.includes(feature))
  )
    throw new Error("Chrome is missing the Windows test launch protections.");
}

async function checkLaunch<T extends Browser | BrowserContext>(
  instance: T,
  browser: Browser | null,
  args: string[],
) {
  if (process.platform !== "win32") return instance;
  try {
    if (!browser) throw new Error("The test Chrome process is unavailable.");
    const cdp = await browser.newBrowserCDPSession();
    try {
      const { arguments: actual } = await cdp.send(
        "Browser.getBrowserCommandLine",
      );
      verifyDisabledFeatures(actual, [
        ...lockoutWorkaround,
        ...disabledFeatures(args),
      ]);
    } finally {
      await cdp.detach();
    }
    return instance;
  } catch (error) {
    await instance.close();
    throw error;
  }
}

export async function launchChrome(
  options: Omit<LaunchOptions, "channel" | "ignoreDefaultArgs"> = {},
) {
  const guarded = await chromeLaunchOptions(process.platform, options.args);
  const browser = await chromium.launch({
    ...options,
    ...guarded,
    ignoreDefaultArgs: guarded.ignoreDefaultArgs ?? [],
    channel: "chrome",
  });
  return checkLaunch(browser, browser, guarded.args);
}

type PersistentOptions = NonNullable<
  Parameters<typeof chromium.launchPersistentContext>[1]
>;

export async function launchChromeProfile(
  profile: string,
  options: Omit<PersistentOptions, "channel" | "ignoreDefaultArgs"> = {},
) {
  const guarded = await chromeLaunchOptions(process.platform, options.args);
  const context = await chromium.launchPersistentContext(profile, {
    ...options,
    ...guarded,
    ignoreDefaultArgs: guarded.ignoreDefaultArgs ?? [],
    channel: "chrome",
  });
  return checkLaunch(context, context.browser(), guarded.args);
}
