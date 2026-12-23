// Settings → general → bring in from other apps: what this computer holds (bots from OpenClaw, Hermes Agent and Grok
// bot's saved files, and the AI tools' memory, skills, tools and instructions), each with its own Bring in, then the
// first run's one prompt for AIs online, and what comes in when its answer is pasted or dropped here.
import { useEffect, useMemo, useState } from "react";

import { myDefaultBot, useViewerEmail } from "@/lib/default-bot";
import { bringChosen, forgetBringRun, localFinds, useBringRun, type LocalFind } from "@/lib/first-run-import";
import { t } from "@/lib/i18n";
import { localSetupImport, lookForSetup, setupImportApi, type SetupImportClient } from "@/lib/setup-import";
import { useStore } from "@/state/store";
import type { SetupDetection } from "../../../../packages/shared/setup-import";
import { useBotMove } from "./BringBots";
import { BringIn, useBringChoice } from "./BringIn";

const LOOK_MS = 4_000;

export function ImportSettings({ client = setupImportApi }: { client?: SetupImportClient }) {
  const { state, dispatch } = useStore();
  const first = myDefaultBot(state.bots, useViewerEmail());
  // only the desktop app on the computer running dusk bot can read what that computer holds
  const local = localSetupImport();
  const move = useBotMove({ look: local });
  const [detection, setDetection] = useState<SetupDetection | null | undefined>(local ? undefined : null);
  const [setupFailed, setSetupFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!local) return;
    let live = true;
    const look = lookForSetup(client, LOOK_MS);
    const settle = (found: SetupDetection | null, failed: boolean) => {
      if (!live) return;
      setDetection(found);
      setSetupFailed(failed);
    };
    void look.found.then((found) => settle(found, false), () => settle(null, true));
    return () => {
      live = false;
      look.cancel();
    };
  }, [client, local, attempt]);
  const lookAgain = () => {
    setDetection(undefined);
    setAttempt((count) => count + 1);
    void move.look();
  };
  const finds = useMemo<LocalFind[] | null>(() => {
    if (!local) return [];
    return move.plan && detection !== undefined ? localFinds(move.plan, detection, { grokExports: true }) : null;
  }, [local, move.plan, detection]);
  // a bringing in that finished before this page opened is not this visit's: what is still here is looked at afresh
  useEffect(() => forgetBringRun(), []);
  const run = useBringRun();
  const choice = useBringChoice(finds);

  const bring = (chosen: readonly LocalFind[]) => {
    void bringChosen(chosen, { client, dispatch, firstBotId: first?.id ?? null, aboutMe: state.config?.profile?.aboutMe ?? "", team: Boolean(state.config?.team) });
  };

  return (
    <section data-import-section="bring" className="flex flex-col gap-4 pt-1 [&_.ui-button]:min-h-7!">
      <p className="m-0 px-3.5 max-sm:px-4 text-pretty text-[13px] leading-[18px] text-ink-secondary">{choice.found ? t("bring.sub") : t("bring.subNone")}</p>
      {finds !== null && (setupFailed || move.incomplete) && (
        <div role="alert" className="flex items-center justify-between gap-3 px-3.5 max-sm:px-4 text-[13px] leading-[18px] text-ink-secondary">
          <span className="min-w-0 text-pretty">{t("bring.lookFailed")}</span>
          <button type="button" className="ui-button shrink-0" onClick={lookAgain}>{t("common.tryAgain")}</button>
        </div>
      )}
      <BringIn finds={finds} choice={choice} grokWaiting={move.plan?.grokWaiting ?? []} run={run} onImport={(find) => bring([find])} />
    </section>
  );
}
