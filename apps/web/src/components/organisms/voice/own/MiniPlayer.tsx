import type { ReactNode } from "react";

import { Pause, Play } from "@/icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { IconButton } from "@/components/atoms/IconButton";
import { clock } from "@/components/organisms/voice/VoiceNoteBubble";
import type { Player } from "./player";
import { Wave } from "./Wave";

export interface PlayableSound { url: string; levels: readonly number[]; seconds: number }

export function PlayerMark({ isPlaying, size = 14 }: { isPlaying: boolean; size?: number }) {
  const Mark = isPlaying ? Pause : Play;
  return <Mark size={size} fill="currentColor" />;
}

export function MiniPlayer({ id, name, line, sound, player, onTryAgain, isMain = false, givesNameTheRoom = false, isInChat = false }: { id: string; name: string; line?: ReactNode; sound: PlayableSound | null; player: Player; onTryAgain?(): void; isMain?: boolean; givesNameTheRoom?: boolean; isInChat?: boolean }) {
  const now = player.of(id), isPlaying = now?.phase === "playing", hasFailed = now?.phase === "failed" || onTryAgain !== undefined;
  return (
    <div data-voice-player={id} className="flex items-center gap-3">
      <IconButton look={isMain ? "primary" : "filled"} size="card" label={t(isPlaying ? "voice.own.pause" : "voice.settings.hear", { voice: name })} busy={now?.phase === "waiting"} disabled={!sound && !onTryAgain}
        onClick={() => { if (sound) player.toggle(id, sound.url, sound.seconds); else onTryAgain?.(); }}>
        <PlayerMark isPlaying={isPlaying} />
      </IconButton>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate font-medium text-ink", isInChat ? "text-body" : "text-label drawer:text-lead")}>{name}</span>
        {(line || hasFailed) && <span className={cn("text-pretty text-ink-secondary", isInChat ? "text-label" : "text-small drawer:text-body")}>{hasFailed ? t("voice.sampleFailed") : line}</span>}
      </span>
      <span className={cn("w-24 shrink-0", givesNameTheRoom && (isInChat ? "max-sm:hidden" : "drawer:hidden"))}><Wave size="small" levels={sound?.levels ?? []} to={isPlaying ? now.heard : 1} /></span>
      <span className="w-7 shrink-0 text-end text-label tabular-nums text-ink-secondary">{sound && clock(sound.seconds)}</span>
    </div>
  );
}
