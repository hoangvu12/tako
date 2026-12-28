import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { Spinner } from "@/components/atoms/Spinner";
import { Film, Play, X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { AttachedFileChip } from "./AttachedFileChip";
import { fileGone, type MessageAttachmentContext } from "./message-file";
import type { GalleryFile } from "./message-files";
import { loadMessageVideo } from "./message-media";
import { Problem } from "@/components/molecules/Problem";

export function VideoAttachment({ file, message }: { file: GalleryFile; message: MessageAttachmentContext }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [gone, setGone] = useState(false);
  const request = useRef<AbortController | null>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (preview) videoRef.current?.focus();
    return () => { if (preview) URL.revokeObjectURL(preview); };
  }, [preview]);

  const load = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    setPreview(null);
    try {
      const blob = await loadMessageVideo(file, message, controller.signal);
      if (!controller.signal.aborted) setPreview(URL.createObjectURL(blob));
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(friendlyError(reason, t("attach.videoUnavailable")));
      setGone(fileGone(reason));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (request.current === controller) request.current = null;
    }
  };
  const close = () => {
    request.current?.abort();
    request.current = null;
    setLoading(false);
    setPreview(null);
    setError("");
    requestAnimationFrame(() => playButton.current?.focus());
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-transparent bg-inset/40">
      <div className={cn("relative flex items-center justify-center bg-inset", !(preview && !error) && "aspect-[4/3]")}>
        {preview && !error ? (
          <video
            ref={videoRef}
            src={preview}
            tabIndex={0}
            controls
            playsInline
            preload="metadata"
            aria-label={t("attach.previewVideo", { name: file.name })}
            className="block h-auto max-h-[70vh] w-full"
            onError={() => setError(t("attach.videoUnavailable"))}
          />
        ) : gone ? (
          <Film size={24} className="text-ink-tertiary" aria-hidden="true" />
        ) : (
          <Pressable
            ref={playButton}
            busy={loading}
            onClick={() => void load()}
            aria-label={t("attach.previewVideo", { name: file.name })}
            className="flex size-full flex-col items-center justify-center gap-2 p-3 text-center text-ink-secondary transition-colors ready:hover:bg-raised/60 ready:hover:text-ink"
          >
            {loading ? <Spinner size="page" /> : <Play size={24} />}
            <span className="text-small leading-[inherit]">{loading ? t("attach.videoLoading") : error ? t("common.tryAgain") : t("attach.loadVideo")}</span>
            {!error && !loading && <span className="text-note leading-[inherit]">{t("attach.videoHint")}</span>}
          </Pressable>
        )}
        {(preview || loading || error) && !gone && (
          <IconButton look="floating" size="row" label={t("attach.closeVideo")} onClick={close} className="absolute end-2 top-2">
            <X size={14} />
          </IconButton>
        )}
        {!preview && !loading && !gone && <Film size={13} className="pointer-events-none absolute start-2 top-2 text-ink-secondary/50" />}
      </div>
      <Problem at="inline" className="px-3 py-2">{error}</Problem>
      <AttachedFileChip file={file} linked={file.linked} message={gone ? undefined : message} className="max-w-none rounded-none border-0 border-t border-transparent bg-transparent" />
    </div>
  );
}
