import { Plus, RotateCcw } from "@/icons";
import type { loadingLine } from "@/lib/app-loading";
import { t } from "@/lib/i18n";
import { retryLoad, type AppState } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { TakoAvatar } from "@/components/atoms/Avatar";
import { ChatNotice } from "@/components/organisms/chat/ChatErrorBanner";
import { openCreateBot } from "@/components/organisms/sidebar/CreateBotDialog";
import { WindowDragStrip } from "./DesktopCapabilities";

export function AppEmptyMain({ loading, notice, say }: { loading: ReturnType<typeof loadingLine>; notice: AppState["notice"]; say?: string }) {
  const empty = !loading.busy && !loading.failed;
  return (
    <main data-app-loading={loading.text} className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-app px-4 text-center">
      <WindowDragStrip />
      <div className="w-full max-w-md"><ChatNotice notice={notice} /></div>
      <div aria-hidden="true"><TakoAvatar color="chrome" size={56} state={loading.busy ? "loading" : "idle"} /></div>
      <div className="flex flex-col gap-1" role={loading.busy ? "status" : loading.failed ? "alert" : undefined}>
        <p className="text-[14px] font-medium leading-5 text-ink">{t(loading.text)}</p>
        {loading.busy && say && <p className="text-[13px] leading-[18px] tracking-[0.015em] text-ink/[0.56]">{say}</p>}
        {!loading.busy && <p className="text-[13px] leading-[18px] tracking-[0.015em] text-ink/[0.56]">{t(loading.failed ? "app.loading.unreachableHint" : "app.empty.hint")}</p>}
        {loading.command && (
          <p className="text-[12px] leading-4 text-ink/[0.56]">
            {t("app.loading.startServer")} <code className="rounded bg-raised px-1.5 py-0.5">pnpm dev:server</code>
          </p>
        )}
      </div>
      {loading.failed && (
        <Button icon={<RotateCcw />} data-app-load-retry="" onClick={retryLoad}>
          {t("app.loading.retry")}
        </Button>
      )}
      {empty && (
        <Button icon={<Plus />} data-app-empty-create="" onClick={() => openCreateBot()}>
          {t("app.empty.create")}
        </Button>
      )}
    </main>
  );
}
