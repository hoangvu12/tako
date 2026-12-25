import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { configWithOwnChoices, noteDeviceFacts, THIS_DEVICE, useDeviceFacts } from "@/lib/device-facts";
import { apiOf, readDeviceInstances } from "@/lib/device-api";
import type { EngineListRead } from "@/lib/engine-list-path";
import { t } from "@/lib/i18n";
import { OtherDeviceContext, type OtherDevice } from "@/lib/other-device";
import { api, StoreContext, useStore, type Action, type AppState, type Bot } from "@/state/store";
import { StoreRefContext, type StoreRef } from "@/state/store-ref-context";
import type { DevicesView } from "../../../../packages/shared/device-link";
import { connectAppsPageFor, openConnectApps } from "./connect-apps/open";
import { AsksOnDevice } from "./AskConfirm";
import { BotEditorContext, useBotEditor } from "./bot-settings/BotEditorContext";
import { DesktopContext, useDesktopCapabilities } from "./DesktopCapabilities";
import { ConnectAiDialog } from "./onboarding/ConnectAi";
import { Toast } from "./ui/Toast";

const SETTINGS_OF_A_DEVICE: ReadonlySet<string | undefined> = new Set([undefined, "connections", "ownServer", "computer", "desktopWorkspaces"]);

const opensDeviceSettings = (action: Action): boolean => action.type === "toggleAppSettings" && action.open === true && SETTINGS_OF_A_DEVICE.has(action.section);

const askPlatforms = () => api<DevicesView>("/api/devices", { background: true }).then((view) => {
  for (const device of view.devices) if (!device.self) noteDeviceFacts(device.id, { platform: device.platform });
}, () => {});

export function OnBotDevice({ of, children }: { of: Pick<Bot, "id" | "device" | "deviceOffline">; children: ReactNode }) {
  const here = useStore();
  const hereRef = useContext(StoreRefContext);
  const editor = useBotEditor();
  const desktop = useDesktopCapabilities();
  const { id, name } = of.device ?? {};
  const offline = of.deviceOffline === true;
  const facts = useDeviceFacts(id ?? THIS_DEVICE);
  const [connecting, setConnecting] = useState(false);
  const [settingsThere, setSettingsThere] = useState(false);
  const [shown, setShown] = useState({ owner: of.id, device: id, moves: 0 });
  if (shown.owner !== of.id || shown.device !== id) {
    setShown({ owner: of.id, device: id, moves: shown.owner === of.id ? shown.moves + 1 : shown.moves });
    setConnecting(false);
    setSettingsThere(false);
  }
  const request = apiOf(id ?? THIS_DEVICE);

  const refreshInstances = useCallback(async (options?: { reportErrors?: boolean } & EngineListRead) => {
    await readDeviceInstances(id ?? THIS_DEVICE, options ?? {}).catch((error) => { if (options?.reportErrors) throw error; });
  }, [id]);
  const refreshModels = useCallback(async (instanceId: string) => {
    const { instances } = await request(`/api/instances/${encodeURIComponent(instanceId)}/refresh-models`, { method: "POST" });
    noteDeviceFacts(id!, { instances });
  }, [id, request]);

  const readFacts = useCallback(async () => {
    await Promise.all([refreshInstances({ cached: true }), request("/api/config").then((config) => noteDeviceFacts(id!, { config }), () => {})]);
  }, [id, request, refreshInstances]);

  useEffect(() => {
    if (!id || offline) return;
    void readFacts();
    void askPlatforms();
  }, [id, offline, readFacts]);
  useRereadOn(id && !offline ? ["settings"] : [], () => void readFacts());

  const hereDispatch = here.dispatch;
  const dispatch = useCallback((action: Action) => {
    if (action.type === "instances") noteDeviceFacts(id!, { instances: action.instances });
    else if (action.type === "configStatus" && !action.ofThisDevice) noteDeviceFacts(id!, { config: action.config });
    else if (action.type === "toggleAppSettings" && action.open && action.section === "engines") setConnecting(true);
    else if (action.type === "togglePlugins" && action.open) openConnectApps(connectAppsPageFor(action.surface), { id: id!, name: name! });
    else if (opensDeviceSettings(action)) setSettingsThere(true);
    else hereDispatch(action);
  }, [id, name, hereDispatch]);

  const state = useMemo<AppState>(() => (id
    ? { ...here.state, instances: facts.instances, config: configWithOwnChoices(facts.config, here.state.config) } : here.state), [id, here.state, facts]);
  const latest = useRef(state);
  latest.current = state;
  const store = useMemo(() => (id ? { ...here, state, dispatch, refreshInstances, refreshModels } : here), [id, here, state, dispatch, refreshInstances, refreshModels]);
  const ref = useMemo<StoreRef | null>(() => (id ? { dispatch, state: () => latest.current } : hereRef), [id, dispatch, hereRef]);
  const other = useMemo<OtherDevice | null>(() => (id ? { id, name: name!, offline } : null), [id, name, offline]);
  const bridge = useMemo(() => (id ? { ...editor, request } : editor), [id, editor, request]);
  const capabilities = useMemo(() => (id ? { ready: true, capabilities: capabilitiesThere(desktop.capabilities, facts.platform) } : desktop), [id, desktop, facts.platform]);

  return (
    <OtherDeviceContext value={other}>
      <StoreRefContext value={ref}>
        <StoreContext value={store}>
          <BotEditorContext value={bridge}>
            <DesktopContext value={capabilities}>
              <AsksOnDevice key={shown.moves} of={of}>{children}</AsksOnDevice>
              {connecting && <ConnectAiDialog tested={null} onClose={() => setConnecting(false)} />}
              {settingsThere && <Toast text={t("otherDevice.settings", { device: name! })} onDone={() => setSettingsThere(false)} data-notice-toast="other-device" />}
            </DesktopContext>
          </BotEditorContext>
        </StoreContext>
      </StoreRefContext>
    </OtherDeviceContext>
  );
}

const PLATFORMS = ["darwin", "win32", "linux"] as const;

function capabilitiesThere(here: DesktopCapabilities, platform: string | undefined): DesktopCapabilities {
  return {
    ...here,
    host: { ...here.host, platform: PLATFORMS.find((known) => known === platform) ?? "other", homeDir: undefined },
  };
}
