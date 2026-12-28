import { useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { configWithOwnChoices, THIS_DEVICE, useDeviceFacts } from "@/lib/device-facts";
import type { EngineListRead } from "@/lib/engine-list-path";
import { phoneApp } from "@/lib/store-app";
import { OtherDeviceContext, type OtherDevice } from "@/lib/other-device";
import { useDevices } from "@/state/server-data/devices";
import { FarComputerFacts, useFarComputer } from "@/state/server-data/far-computer";
import { StoreContext, useStore, type Action, type AppState, type Bot } from "@/state/store";
import { StoreRefContext, type StoreRef } from "@/state/store-ref-context";
import { connectAppsPageFor, openConnectApps } from "@/components/organisms/connect-apps/open";
import { AsksOnDevice } from "./AskConfirm";
import { BotEditorOn } from "@/components/organisms/bot-panel/BotEditorContext";
import { DesktopContext, useDesktopCapabilities } from "./DesktopCapabilities";
import { ConnectAiDialog } from "@/components/organisms/onboarding/ConnectAi";

export function OnBotDevice({ of, children }: { of: Pick<Bot, "id" | "device" | "deviceOffline">; children: ReactNode }) {
  const here = useStore();
  const hereRef = useContext(StoreRefContext);
  const desktop = useDesktopCapabilities();
  const { id, name } = of.device ?? {};
  const offline = of.deviceOffline === true;
  const facts = useDeviceFacts(id ?? THIS_DEVICE);
  const platform = useDevices().value?.devices.find((device) => device.id === id)?.platform;
  const [connecting, setConnecting] = useState(false);
  const [shown, setShown] = useState({ owner: of.id, device: id, moves: 0 });
  if (shown.owner !== of.id || shown.device !== id) {
    setShown({ owner: of.id, device: id, moves: shown.owner === of.id ? shown.moves + 1 : shown.moves });
    setConnecting(false);
  }
  const far = useFarComputer(id ?? THIS_DEVICE);

  const refreshInstances = useCallback(async (options?: { reportErrors?: boolean } & EngineListRead) => {
    await far.listAiAppsAgain(options ?? {}).catch((error) => { if (options?.reportErrors) throw error; });
  }, [far]);

  const hereDispatch = here.dispatch;
  const dispatch = useCallback((action: Action) => {
    if (action.type === "instances") far.note({ instances: action.instances });
    else if (action.type === "configStatus" && !action.ofThisDevice) far.note({ config: action.config });
    else if (action.type === "toggleAppSettings" && action.open && action.section === "engines" && phoneApp()) setConnecting(true);
    else if (action.type === "toggleAppSettings") hereDispatch({ ...action, device: { id: id!, name: name! } });
    else if (action.type === "togglePlugins" && action.open) openConnectApps(connectAppsPageFor(action.surface), { id: id!, name: name! });
    else hereDispatch(action);
  }, [id, name, far, hereDispatch]);

  const state = useMemo<AppState>(() => (id
    ? { ...here.state, instances: facts.instances, config: configWithOwnChoices(facts.config, here.state.config) } : here.state), [id, here.state, facts]);
  const latest = useRef(state);
  latest.current = state;
  const store = useMemo(() => (id ? { ...here, state, dispatch, refreshInstances, refreshModels: far.refreshModels } : here), [id, here, state, dispatch, refreshInstances, far]);
  const ref = useMemo<StoreRef | null>(() => (id ? { dispatch, state: () => latest.current } : hereRef), [id, dispatch, hereRef]);
  const other = useMemo<OtherDevice | null>(() => (id ? { id, name: name!, offline } : null), [id, name, offline]);
  const capabilities = useMemo(() => (id ? { ready: true, capabilities: capabilitiesThere(desktop.capabilities, platform) } : desktop), [id, desktop, platform]);

  return (
    <OtherDeviceContext value={other}>
      {id && !offline && <FarComputerFacts key={id} />}
      <StoreRefContext value={ref}>
        <StoreContext value={store}>
          <BotEditorOn deviceId={id}>
            <DesktopContext value={capabilities}>
              <AsksOnDevice key={shown.moves} of={of}>{children}</AsksOnDevice>
              <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} onClose={() => setConnecting(false)} />}</WindowPresence>
            </DesktopContext>
          </BotEditorOn>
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
