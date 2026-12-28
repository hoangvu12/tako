import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ config: undefined as import("@/state/store").ConfigStatus | undefined }));
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (original) => ({ ...await original<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(), useDesktopCapabilities: () => ({ capabilities: {} }) }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(),
  useStore: () => ({ state: { appSettingsSection: "connections", bots: [], instances: [], config: fixture.config }, dispatch: vi.fn() }),
}));

beforeEach(() => {
  fixture.config = undefined;
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { addEventListener() {}, documentElement: { dataset: {} } });
  setLocale("en");
});

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("Settings → Connections", () => {
  it("points OpenCode users at `opencode auth login` for other providers, in that row's dialog", async () => {
    const { OpenCodeProviderKeys } = await import("@/components/organisms/keys/KeyPanels");
    const html = renderToStaticMarkup(createElement(OpenCodeProviderKeys));
    expect(html).toContain("More providers for OpenCode bots");
    expect(html).toContain('<code class="font-mono">opencode auth login</code>');
  });

  it("offers keys for other OpenCode providers next to the OpenCode key", async () => {
    const { SettingsModal } = await import("./SettingsModal");
    const html = renderToStaticMarkup(createElement(SettingsModal));
    const opencode = html.indexOf('data-api-key-row="opencodeGo"');
    expect(opencode).toBeGreaterThan(0);
    expect(html.indexOf('data-key-row="opencodeProviders"')).toBeGreaterThan(opencode);
    expect(html).toContain("Keys for other OpenCode providers");
  });
});
