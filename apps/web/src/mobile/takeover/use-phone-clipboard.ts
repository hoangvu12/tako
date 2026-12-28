import { useCallback, useRef } from "react";
import type { PreviewStreamInput } from "@/lib/browser-stream-client";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { haptic } from "../haptics";
import type { MobilePlatform } from "../platform";

export function usePhoneClipboard({ platform, send, showToast }: {
  platform: MobilePlatform;
  send: (input: PreviewStreamInput) => boolean;
  showToast: (message: string) => void;
}) {
  const copyRequested = useRef(false);

  const paste = useCallback(async (provided?: string) => {
    const text = provided !== undefined ? provided : await platform.readClipboard?.().catch(() => null);
    if (!text) {
      haptic("error");
      showToast(t("desktopViewer.clipboardEmpty"));
      return;
    }
    send({ type: "text", text });
    haptic("success");
    showToast(t("desktopViewer.pasted"));
  }, [platform, send, showToast]);

  const remoteCopied = useCallback((text: string) => {
    const requested = copyRequested.current;
    copyRequested.current = false;
    if (!text) {
      if (requested) {
        haptic("error");
        showToast(t("desktopViewer.nothingSelected"));
      }
      return;
    }
    void (async () => {
      const ok = platform.writeClipboard
        ? await platform.writeClipboard(text).catch(() => false)
        : (await copyText(text)) === "copied";
      if (ok) {
        haptic("success");
        showToast(t("desktopViewer.copiedToPhone"));
      } else {
        haptic("error");
      }
    })();
  }, [platform, showToast]);

  const copy = useCallback(() => {
    copyRequested.current = true;
    send({ type: "copy" });
  }, [send]);

  return { paste, remoteCopied, copy };
}
