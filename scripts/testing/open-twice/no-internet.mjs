const HERE = /^(?:127\.|localhost$|\[::1\]$)/, real = globalThis.fetch;
const RELEASES = [{ tag_name: "v1.0.0", published_at: "2026-12-01T00:00:00Z", body: "- Bots remember the ferry times" }];
globalThis.fetch = async (input, init) => {
  const { hostname, pathname } = new URL(input instanceof Request ? input.url : input);
  if (HERE.test(hostname)) return real(input, init);
  if (hostname === "api.github.com" && pathname.endsWith("/releases")) return Response.json(RELEASES);
  throw new TypeError("fetch failed");
};
