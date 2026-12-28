import { useCallback, useEffect, useRef, useState } from "react";
import { attachmentBasename } from "@/lib/composer-attachments";
import { canonicalDownloadFilename } from "@/lib/download-filename";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { saveFile } from "@/lib/save-file";
import { fileGone, requestMessageFile, type MessageAttachmentContext } from "./message-file";

export interface MessageFolderListing {
  name: string;
  entries: { name: string; bytes: number; mime: string }[];
  truncated: boolean;
}

export function useLocalFileSave(filePath: string, name?: string, message?: MessageAttachmentContext, entry?: string) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [folder, setFolder] = useState<MessageFolderListing | null>(null);
  const [reason, setReason] = useState("");
  const [savedTo, setSavedTo] = useState("");
  const [refusal, setRefusal] = useState<unknown>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    return () => {
      request.current?.abort();
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  useEffect(() => {
    request.current?.abort();
    request.current = null;
    saving.current = false;
    setReason("");
    setSavedTo("");
    setRefusal(null);
    setFolder(null);
    setState("idle");
  }, [filePath, entry, message?.messageId, message?.threadId]);

  const save = useCallback(async () => {
    if (saving.current || !message) return;
    saving.current = true;
    if (resetTimer.current) {
      clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    setReason("");
    setRefusal(null);
    setState("saving");
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await requestMessageFile(filePath, message, controller.signal, entry === undefined ? { list: true } : { entry });
      if (response.headers.get("x-tako-folder") === "1") {
        const listing = await response.json() as MessageFolderListing;
        if (controller.signal.aborted) return;
        setFolder(listing);
        setState("idle");
        return;
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const saved = canonicalDownloadFilename({
        contentDisposition: response.headers.get("content-disposition"),
        fallback: name || entry || attachmentBasename(filePath),
        source: filePath,
        mime: blob.type || response.headers.get("content-type"),
      });
      const outcome = await saveFile(new File([blob], saved, { type: blob.type || "application/octet-stream" }));
      if (controller.signal.aborted) return;
      if (outcome === "shared") {
        setState("idle");
        return;
      }
      setSavedTo(saved);
      setState("saved");
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => {
        setState("idle");
      }, 4000);
    } catch (error) {
      if (controller.signal.aborted) return;
      setReason(friendlyError(error, t("attach.saveFailed")));
      setRefusal(error);
      setState("failed");
    } finally {
      if (request.current === controller) {
        request.current = null;
        saving.current = false;
      }
    }
  }, [filePath, entry, message?.messageId, message?.threadId, name]);

  const outsideWorkspace = (refusal as { code?: unknown } | null)?.code === "outside_workspace";
  return { state, reason, savedTo, outsideWorkspace, retryable: state === "failed" && !outsideWorkspace && !fileGone(refusal), folder, save };
}

export function saveFailureText(save: { reason: string; outsideWorkspace: boolean }): string {
  return save.outsideWorkspace ? t("attach.outsideWorkspace") : save.reason;
}
