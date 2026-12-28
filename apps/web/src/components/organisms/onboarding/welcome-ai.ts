import { useCallback, useEffect, useRef, useState } from "react";
import { aiSignInKey, type AiTestState } from "../../../../../../packages/shared/ai-ranking";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { welcomeAi } from "@/lib/onboarding";
import { api, type InstanceInfo } from "@/state/store";

type Answer = { ok?: boolean | null; error?: string } | undefined;
type Known = { state: AiTestState; error?: string };

const keyOf = (instance: InstanceInfo) => `${instance.instanceId}\n${aiSignInKey(instance.snapshot)}`;
/** As the new-bot default sees it: an AI that offers no model yet (OpenCode still listing them) can't run a bot. */
const runs = (instance: InstanceInfo) =>
  engineReady(instance) && Boolean(instance.models.default.trim() || instance.models.options.some((option) => option.id.trim()));

/** How long the first run waits on an AI's test message before it shows the cards instead: past the server's own 90 s
 * check, so a slow cold start (Claude Code on Windows) is answered by the server, never cut off here. */
export const WELCOME_CHECK_MS = 100_000;

export function checkFailed(error: unknown): Known {
  return error instanceof DOMException && error.name === "TimeoutError" ? { state: "failed" } : { state: "untestable" };
}

export type WelcomeAiNow = NonNullable<ReturnType<typeof welcomeAi<InstanceInfo>>> & {
  error?: string;
  retry(): void;
};

export function useWelcomeAi(instances: readonly InstanceInfo[]): WelcomeAiNow | null {
  const [answers, setAnswers] = useState<Record<string, Known>>({});
  const asked = useRef(new Set<string>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const ask = useCallback((key: string) => {
    if (asked.current.has(key)) return;
    asked.current.add(key);
    const instanceId = key.slice(0, key.indexOf("\n"));
    void api<Answer>(`/api/instances/${encodeURIComponent(instanceId)}/check`, { method: "POST", body: "{}", timeoutMs: WELCOME_CHECK_MS })
      .then((answer): Known => answer?.ok === true ? { state: "passed" } : answer?.ok === false
        ? { state: "failed", ...(answer.error ? { error: answer.error } : {}) } : { state: "untestable" }, checkFailed)
      .then((known) => {
        asked.current.delete(key);
        if (live.current) setAnswers((current) => ({ ...current, [key]: known }));
      });
  }, []);
  const known = (instance: InstanceInfo): Known | undefined => answers[keyOf(instance)]
    ?? (instance.aiTest && instance.aiTest !== "testing" ? { state: instance.aiTest, ...(instance.aiTestError ? { error: instance.aiTestError } : {}) } : undefined);
  const found = welcomeAi(instances, runs, (instance) => known(instance)?.state);
  const asking = found?.state === "testing" ? keyOf(found.instance) : null;
  useEffect(() => {
    if (asking) ask(asking);
  }, [asking, ask]);
  if (!found) return null;
  const key = keyOf(found.instance);
  const error = found.state === "failed" ? known(found.instance)?.error : undefined;
  return {
    ...found,
    ...(error ? { error } : {}),
    retry: () => {
      setAnswers((current) => ({ ...current, [key]: { state: "testing" } }));
      ask(key);
    },
  };
}
