import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

import { fillLogin, type FillLoginDeps, type FillLoginOutcome } from "../../login-fill.ts";

export const DEVICE_LOGIN_TOOL = "agent_browser_fill_login";

export const loginToFill = z.strictObject({
  login: z.strictObject({
    id: z.string(), username: z.string(), source: z.enum(["card", "settings", "1password"]),
    site: z.string(), hosts: z.array(z.string()), exactHost: z.boolean(),
    secrets: z.strictObject({
      password: z.string(),
      /** Security: never the authenticator key, which would make codes for good. */
      codes: z.array(z.strictObject({ code: z.string(), leftMs: z.number() })).nullable(),
    }),
  }),
  submit: z.boolean(),
});
export type LoginToFill = z.infer<typeof loginToFill>;

export const loginOutcome = z.object({
  ok: z.boolean(),
  text: z.string(),
  loginId: z.string().optional(),
  rejected: z.object({ step: z.enum(["login", "code"]), alert: z.string() }).optional(),
});

export function fillUnlessStopped({ login: { secrets, ...login }, submit }: LoginToFill, deps: FillLoginDeps, signal: AbortSignal): Promise<FillLoginOutcome> {
  const unlessStopped = (act: (text: string) => Promise<void>) => async (text: string) => {
    signal.throwIfAborted();
    await act(text);
  };
  const totp = secrets.codes?.map(({ code, leftMs }) => ({ code, until: Date.now() + leftMs })) ?? null;
  return fillLogin({ submit, candidates: async () => [{ ...login, secrets: async () => ({ password: secrets.password, totp }) }], available: async () => [] }, {
    ...deps,
    insertText: unlessStopped(deps.insertText), press: unlessStopped(deps.press), click: unlessStopped(deps.click),
    sleep: (ms) => sleep(ms, undefined, { signal }),
  });
}
