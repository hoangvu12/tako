import { useEffect, useRef, useState } from "react";

import { openExternalLink } from "@/lib/app-links";
import { hostedMcpApp, hostedServerName, type HostedApp, type HostedMcpAppId } from "@/lib/hosted-mcp-apps";
import { t } from "@/lib/i18n";
import type { McpSignInStatus } from "@/lib/mcp-sign-in";
import { friendlyError } from "@/lib/plain-error";
import type { LocaleKey } from "@/locales";
import { useToolServers, useToolServerSaves, useToolServerSignIn, useToolServerTest } from "@/state/server-data/tool-servers";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import type { OwnMcpServerRow } from "../../../../../../packages/shared/own-mcp-servers";
import type { McpMessage } from "./McpResultBudgetField";
import type { McpServerSubmission } from "./McpServerEditor";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";
import { signedInToolsCheck, toolsCheck, type ProbeResult } from "./tool-server-check";

export const SWITCH_SETTLE_MS = 1_500;

export type ListedServer = McpServerListing | OwnMcpServerRow;

export const hostedOf = (server: ListedServer) => !("source" in server) && isRemoteMcpListing(server) ? hostedMcpApp(server) : undefined;

export function useToolServersPanel() {
  const { value, failed: listFailed, whyFailed, askAgain } = useToolServers();
  const servers = value?.servers ?? null, own = value?.own ?? [];
  const saves = useToolServerSaves(), signIns = useToolServerSignIn(), testServer = useToolServerTest<ProbeResult>();
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | McpMessage | null>(null);
  const [notice, setNotice] = useState<(McpMessage & { stateKey?: LocaleKey }) | null>(null);
  const [probe, setProbe] = useState<Record<string, ProbeResult>>({});
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const signInAbort = useRef<AbortController | null>(null);
  const signInComplete = useRef<((result: McpSignInStatus) => void) | null>(null);
  const [signInFlow, setSignInFlow] = useState<McpSignInStatus | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const [callbackError, setCallbackError] = useState<string | null>(null);
  const [completingSignIn, setCompletingSignIn] = useState(false);
  const [fixingKeys, setFixingKeys] = useState(false);
  const switchedOn = useRef<Record<string, number>>({});
  const tests = useRef(new Map<string, { controller: AbortController; switchesOn: boolean }>());
  const [testing, setTesting] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [cardFailure, setCardFailure] = useState<{ id: HostedMcpAppId; message: string } | null>(null);
  const mounted = useRef(true);

  const loading = asking || (servers === null && !listFailed);
  const forgetProbe = (name: string) => setProbe((current) => {
    const next = { ...current };
    delete next[name];
    return next;
  });

  const ask = async () => {
    setAsking(true);
    await askAgain();
    setAsking(false);
  };

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const closeEditor = () => { setEditing(null); setFixingKeys(false); };
  const openEditor = (name: string | "new", keys = false) => {
    setEditing(name);
    setFixingKeys(keys);
    setError(null);
    setNotice(null);
  };

  const syncTesting = () => setTesting(new Map([...tests.current].map(([name, test]) => [name, test.switchesOn])));
  const runTest = async (name: string, switchesOn: boolean, work: (signal: AbortSignal) => Promise<ProbeResult>): Promise<ProbeResult | null> => {
    tests.current.get(name)?.controller.abort();
    const controller = new AbortController();
    tests.current.set(name, { controller, switchesOn });
    syncTesting();
    setError(null);
    forgetProbe(name);
    try {
      const result = await work(controller.signal);
      return controller.signal.aborted || !mounted.current ? null : result;
    } catch (cause) {
      if (controller.signal.aborted) return null;
      throw cause;
    } finally {
      if (tests.current.get(name)?.controller === controller) {
        tests.current.delete(name);
        if (mounted.current) syncTesting();
      }
    }
  };
  const cancelTest = (name: string) => tests.current.get(name)?.controller.abort();
  useEffect(() => () => { for (const test of tests.current.values()) test.controller.abort(); }, []);

  const connect = async (name: string, saved = false): Promise<ProbeResult | null> => {
    let result = await runTest(name, true, async (signal) => {
      const tested = await toolsCheck(name, testServer, signal);
      if (!tested.ok) return tested;
      try {
        await saves.turn(name, true);
        switchedOn.current[name] = Date.now();
        return tested;
      } catch (cause) {
        if (signal.aborted) throw cause;
        return { ok: false, error: friendlyError(cause) };
      }
    });
    if (!result) return null;
    if (saved) result = { ...result, saved: true };
    const settled = result;
    setProbe((current) => ({ ...current, [name]: settled }));
    return result;
  };

  const addServers = async (items: McpServerSubmission[]) => {
    setBusy("save");
    setError(null);
    setNotice(null);
    const added: string[] = [];
    let latest = servers ?? [];
    try {
      for (const item of items) {
        latest = await saves.add({ name: item.name, ...item.body });
        added.push(item.name);
      }
    } catch (cause) {
      setError(friendlyError(cause));
    }
    setBusy(null);
    if (added.length) closeEditor();
    for (const name of added) {
      const result = await connect(name, true);
      const server = latest.find((each) => each.name === name);
      if (result?.auth === "required" && server && added.length === 1 && mounted.current) await signIn(server);
    }
  };

  const saveEdit = async ([item]: McpServerSubmission[]) => {
    const existing = servers?.find((server) => server.name === editing);
    if (!item || !existing) return;
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      await saves.replace(item.name, { ...item.body, enabled: existing.enabled });
      closeEditor();
    } catch (cause) {
      setError(friendlyError(cause));
      setBusy(null);
      return;
    }
    setBusy(null);
    if (!existing.runsOn) await connect(item.name, true);
  };

  const connectAndSignIn = async (server: McpServerListing) => {
    setNotice(null);
    const result = await connect(server.name);
    if (result?.auth === "required" && mounted.current) await signIn(server);
  };

  const toggle = (server: McpServerListing) => {
    if (server.enabled && Date.now() - (switchedOn.current[server.name] ?? 0) < SWITCH_SETTLE_MS) {
      setNotice({ key: "mcp.switchedOnByTest", params: { name: server.name } });
      return;
    }
    if (!server.enabled && !server.runsOn) {
      void connectAndSignIn(server);
      return;
    }
    return switchTo(server, !server.enabled);
  };

  const switchTo = async (server: McpServerListing, enabled: boolean) => {
    setBusy(`toggle:${server.name}`);
    setError(null);
    try {
      await saves.turn(server.name, enabled);
      setNotice({
        key: "mcp.toggled",
        params: { name: server.name },
        stateKey: enabled ? "mcp.state.on" : "mcp.state.off",
      });
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setBusy(null);
    }
  };

  const test = async (server: McpServerListing) => {
    const result = await runTest(server.name, false, (signal) => toolsCheck(server.name, testServer, signal));
    if (result) setProbe((current) => ({ ...current, [server.name]: result }));
  };

  async function signIn(server: ListedServer) {
    const controller = new AbortController();
    signInAbort.current = controller;
    setSigningIn(server.name);
    setSignInFlow(null);
    setCallbackUrl("");
    setCallbackError(null);
    setError(null);
    setCardFailure(null);
    setNotice(null);
    forgetProbe(server.name);
    const hosted = hostedOf(server);
    try {
      const result = await signIns.run(server.name, { open: openExternalLink, signal: controller.signal, onStarted: (status, complete) => {
        setSignInFlow(status);
        signInComplete.current = complete;
      } });
      if (!mounted.current || controller.signal.aborted) return;
      if (result.phase === "succeeded" && "source" in server) return;
      if (result.phase === "succeeded") {
        setSignInFlow({ ...result, flowId: null, authorizationUrl: null });
        const tested = hosted ? await signedInToolsCheck(server.name, testServer, controller.signal, hosted.label) : await toolsCheck(server.name, testServer, controller.signal);
        if (controller.signal.aborted || !mounted.current) return;
        setProbe((current) => ({ ...current, [server.name]: tested }));
        if (!tested.ok) return;
        await saves.turn(server.name, true);
        if (hosted) setNotice({ key: "hostedMcp.connected", params: { service: hosted.label } });
      } else if (result.phase !== "cancelled") {
        setProbe((current) => ({ ...current, [server.name]: { ok: false, error: result.message || t("mcp.auth.failed") } }));
      }
    } catch (cause) {
      if (mounted.current && !controller.signal.aborted) setProbe((current) => ({ ...current, [server.name]: { ok: false, error: friendlyError(cause) } }));
    } finally {
      if (signInAbort.current === controller) {
        signInAbort.current = null;
        signInComplete.current = null;
        setCompletingSignIn(false);
        setSigningIn(null);
        setSignInFlow(null);
        setCallbackUrl("");
        setCallbackError(null);
      }
    }
  }

  const connectHosted = async (app: HostedApp) => {
    if (!servers || busy !== null || signingIn !== null) return;
    const existing = servers.find((server) => hostedOf(server) === app);
    if (existing) { await signIn(existing); return; }
    setBusy(`hosted:${app.id}`);
    setError(null);
    setCardFailure(null);
    setNotice(null);
    let added: McpServerListing | undefined;
    try {
      const name = hostedServerName(app, servers);
      added = (await saves.add({ name, type: "http", url: app.url, enabled: false })).find((server) => server.name === name && hostedOf(server) === app);
      if (!added) throw new Error(t("hostedMcp.setupFailed", { service: app.label }));
    } catch (cause) {
      if (mounted.current) setCardFailure({ id: app.id, message: friendlyError(cause) });
    } finally { if (mounted.current) setBusy(null); }
    if (added && mounted.current) await signIn(added);
  };

  const completeSignIn = async () => {
    if (!signingIn || !signInFlow?.flowId || completingSignIn) return;
    const controller = signInAbort.current;
    setCompletingSignIn(true);
    setCallbackError(null);
    try {
      const result = await signIns.finish(signingIn, signInFlow.flowId, callbackUrl);
      if (signInAbort.current === controller) signInComplete.current?.(result);
    } catch (cause) {
      if (signInAbort.current === controller) setCallbackError(friendlyError(cause));
    } finally {
      if (signInAbort.current === controller) setCompletingSignIn(false);
    }
  };

  const signOut = async (server: ListedServer, card?: HostedApp) => {
    setBusy(`signout:${server.name}`);
    setError(null);
    setCardFailure(null);
    setNotice(null);
    forgetProbe(server.name);
    try {
      if (hostedOf(server)) await saves.turn(server.name, false);
      await saves.signOut(server.name);
    } catch (cause) {
      const message = friendlyError(cause);
      if (card) setCardFailure({ id: card.id, message }); else setError(message);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => () => signInAbort.current?.abort(), []);

  const remove = async (server: McpServerListing) => {
    if (!(await askConfirm({ title: t("confirm.mcpRemoveTitle", { name: server.name }), body: t("confirm.mcpRemoveBody"), confirmLabel: t("confirm.remove") }))) return;
    setBusy(`delete:${server.name}`);
    setError(null);
    try {
      await saves.remove(server.name);
      forgetProbe(server.name);
      if (editing === server.name) closeEditor();
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setBusy(null);
    }
  };

  return {
    servers, own, listFailed, whyFailed, loading, ask,
    busy, error, notice, probe, testing, cardFailure,
    editing, fixingKeys, openEditor, closeEditor, addServers, saveEdit,
    connect, toggle, test, cancelTest, remove,
    signingIn, signInFlow, signIn, signOut, connectHosted, cancelSignIn: () => signInAbort.current?.abort(),
    callbackUrl, setCallbackUrl, callbackError, setCallbackError, completingSignIn, completeSignIn,
  };
}

export type ToolServersPanel = ReturnType<typeof useToolServersPanel>;
