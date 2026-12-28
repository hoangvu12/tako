import { useId, useState } from "react";

import { ChevronDown, ChevronRight } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { Button } from "@/components/atoms/Button";
import { Spinner } from "@/components/atoms/Spinner";
import { TextButton } from "@/components/atoms/TextButton";
import { TextField } from "@/components/atoms/TextField";
import { Fold } from "@/components/molecules/Fold";
import { Problem } from "@/components/molecules/Problem";
import { hostedOf, type ListedServer, type ToolServersPanel } from "./use-tool-servers-panel";

function PasteBack({ name, panel }: { name: string; panel: ToolServersPanel }) {
  const { callbackUrl, completingSignIn } = panel;
  return (
    <>
      <label className="mt-3 block" htmlFor={`mcp-callback-${name}`}>{t("mcp.auth.callbackUrl")}</label>
      <TextField id={`mcp-callback-${name}`} value={callbackUrl} disabled={completingSignIn} onValueChange={panel.setCallbackUrl}
        autoComplete="off" spellCheck={false} placeholder="http://127.0.0.1:…/mcp-oauth/callback?…" className="mt-1" />
      <Button look="primary" size="row" busy={completingSignIn} busyLabel={t("mcp.auth.completing")} disabled={!callbackUrl.trim()} onClick={() => void panel.completeSignIn()} className="mt-2">
        {t("mcp.auth.complete")}
      </Button>
    </>
  );
}

function FromAnotherComputer({ name, panel }: { name: string; panel: ToolServersPanel }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <TextButton size="small" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="-ms-1.5">
        <span className="inline-flex items-center gap-1">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} className="rtl:-scale-x-100" />} {t("mcp.auth.otherComputer")}</span>
      </TextButton>
      <Fold id={id} open={open} keepMounted>
        <p className="m-0 pt-2 leading-relaxed">{t("mcp.auth.otherComputerHint")}</p>
        <PasteBack name={name} panel={panel} />
      </Fold>
    </div>
  );
}

export function ServerSignIn({ server, panel }: { server: ListedServer; panel: ToolServersPanel }) {
  const { signInFlow, callbackError } = panel;
  if (panel.signingIn !== server.name) return null;
  const hosted = hostedOf(server);
  const link = signInFlow?.authorizationUrl;
  return (
    <div className="space-y-2 pt-1.5 text-small text-ink-secondary">
      <div role="status" className="flex items-center gap-2">
        <Spinner size="note" /> {signInFlow?.phase !== "succeeded" ? t("mcp.auth.waiting") : hosted ? t("hostedMcp.loadingTools", { service: hosted.label }) : t("mcp.auth.loadingTools")}
      </div>
      {link && mcpSignInLink(link) && (
        <div>
          <TextButton look="accent" size="small" onClick={() => void openExternalLink(link).catch(() => panel.setCallbackError(t("mcp.auth.openFailed")))} className="-ms-1.5">
            {t("mcp.auth.openAgain")}
          </TextButton>
        </div>
      )}
      {signInFlow?.flowId && (signInFlow.pasteBack
        ? <div>
            <p className="leading-relaxed text-ink">{t("mcp.auth.pasteBackHint")}</p>
            <PasteBack name={server.name} panel={panel} />
          </div>
        : <FromAnotherComputer name={server.name} panel={panel} />)}
      <Problem at="inline">{callbackError}</Problem>
    </div>
  );
}
