// Adapted from pingdotgg/t3code@00cdceb1 apps/web/src/browser/ServerBrowserSurface.tsx, MIT License, Copyright (c)
// 2026 T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified.
import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { Problem } from "@/components/molecules/Problem";
import { X } from "@/icons";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

const NOTICE_LIMIT = 3;
const ERROR_NOTICE_MS = 6_000;

type NoticeInput =
  | { kind: "clipboard"; text: string }
  | { kind: "error"; message: string };
type Notice = NoticeInput & { id: number };

export function usePageNotices() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeId = useRef(0);
  const dismiss = useCallback((id: number) => setNotices((current) => current.filter((notice) => notice.id !== id)), []);
  const notify = useCallback((notice: NoticeInput) => {
    const id = ++noticeId.current;
    setNotices((current) => [...current.slice(-(NOTICE_LIMIT - 1)), { ...notice, id }]);
    if (notice.kind === "error") setTimeout(() => dismiss(id), ERROR_NOTICE_MS);
  }, [dismiss]);
  return { notices, notify, dismiss };
}

function CopyPageText({ text, onCopied }: { text: string; onCopied: () => void }) {
  const [isFailed, setFailed] = useState(false);
  const copy = async () => {
    if (await copyText(text) === "failed") setFailed(true);
    else onCopied();
  };
  return (
    <Button size="row" onClick={() => void copy()}>
      <SteadyLabel words={[t("engineSetup.copy"), t("common.notCopied")]}>{t(isFailed ? "common.notCopied" : "engineSetup.copy")}</SteadyLabel>
    </Button>
  );
}

export function PageNotices({ notices, dismiss }: Pick<ReturnType<typeof usePageNotices>, "notices" | "dismiss">) {
  if (!notices.length) return null;
  return (
    <div className="absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-2" role="status">
      {notices.map((notice) => (
        <div key={notice.id} className="flex max-w-full items-center gap-2 rounded-xl border border-transparent bg-card px-3 py-2 text-small text-ink shadow-lg">
          {notice.kind === "clipboard" ? (
            <>
              <span className="min-w-0 truncate">{t("browser.stream.copiedText")}</span>
              <CopyPageText text={notice.text} onCopied={() => dismiss(notice.id)} />
            </>
          ) : <Problem at="sentence" className="min-w-0">{notice.message}</Problem>}
          <IconButton square size="tight" label={t("chat.error.dismiss")} onClick={() => dismiss(notice.id)}><X size={12} /></IconButton>
        </div>
      ))}
    </div>
  );
}
