import { useEffect, useRef, useState } from "react";
import { IconButton, IconLink } from "@/components/atoms/IconButton";
import { Download, Music, Play } from "@/icons";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { MessageAttachmentContext } from "./message-file";
import type { GalleryFile } from "./message-files";
import { loadMessageAudio } from "./message-media";

export function AudioAttachment({ file, message }: { file: GalleryFile; message: MessageAttachmentContext }) {
  const [src, setSrc] = useState<string | null>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const playerRef = useRef<HTMLAudioElement>(null);
  const focusPlayer = useRef(false);
  useEffect(() => {
    if (!src || !focusPlayer.current) return;
    focusPlayer.current = false;
    const at = document.activeElement;
    if (at === null || at === document.body || at === playRef.current) playerRef.current?.focus();
  }, [src]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const load = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    focusPlayer.current = document.activeElement === playRef.current;
    setLoading(true);
    setError("");
    try {
      const blob = await loadMessageAudio(file, message, controller.signal);
      if (!controller.signal.aborted) setSrc(URL.createObjectURL(blob));
    } catch (reason) {
      if (!controller.signal.aborted) setError(friendlyError(reason, t("attach.audioUnavailable")));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (request.current === controller) request.current = null;
    }
  };

  return (
    <div className="inline-flex w-72 max-w-full flex-col gap-1.5 rounded-2xl border border-transparent bg-inset/60 px-3 py-2.5 text-left">
      <div className="flex items-center gap-2">
        {src ? <Music size={14} className="shrink-0 text-accent" aria-hidden="true" />
          : (
            <IconButton ref={playRef} look="filled" size="row" busy={loading} onClick={() => void load()} label={t("attach.previewAudio", { name: file.name })}>
              <Play size={13} fill="currentColor" />
            </IconButton>
          )}
        <span className="min-w-0 flex-1 truncate text-small leading-[inherit] font-medium text-ink" title={file.name}>{file.name}</span>
        {src && <IconLink href={src} download={file.name} size="row" label={t("attach.saveAria", { name: file.name })}><Download size={14} /></IconLink>}
      </div>
      {src && !error && <audio ref={playerRef} src={src} controls autoPlay preload="metadata" aria-label={t("attach.previewAudio", { name: file.name })} onError={() => { setSrc(null); setError(t("attach.audioUnavailable")); }} className="h-9 w-full" />}
      {error && <div role="alert" className="text-note leading-[inherit] text-danger">{error}</div>}
    </div>
  );
}
