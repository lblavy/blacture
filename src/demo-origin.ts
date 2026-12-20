const demoOrigins = new Set([
  "https://demo.blacture.blavy.eu",
  "https://blacture-demo.pages.dev",
]);

export function isDemoOrigin(url: URL) {
  return (
    demoOrigins.has(url.origin) ||
    (url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  );
}
