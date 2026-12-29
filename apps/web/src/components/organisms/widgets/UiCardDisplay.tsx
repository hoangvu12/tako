import { useMemo, useRef, useState, type CSSProperties } from "react";
import * as glyphs from "@/icons";
import { CircleAlert, ImageOff, Maximize2, Pause, Play, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { UiComponent } from "../../../../../../packages/shared/ui-card";
import { Pressable } from "@/components/atoms/Pressable";
import { IconButton } from "@/components/atoms/IconButton";
import { BareSlider } from "@/components/atoms/Slider";
import { ChatMarkdown } from "@/components/organisms/chat/ChatMarkdown";
import { CodeBlock } from "@/components/organisms/chat/CodeBlock";
import { Progress } from "@/components/atoms/Progress";
import { BADGE_DOT, BADGE_INK, BADGE_SIZE, BADGE_SOLID, MARKDOWN } from "./card-style";
import { clock, decorativeBars, Waveform } from "@/components/organisms/voice/VoiceNoteBubble";

const text = (component: UiComponent, field: string): string | undefined =>
  typeof component[field] === "string" ? component[field] : undefined;

const UI_GLYPHS: ReadonlyMap<string, GlyphIcon> = new Map(
  Object.values(glyphs as Record<string, unknown>)
    .filter((value): value is GlyphIcon => typeof value === "function" && typeof (value as Partial<GlyphIcon>).slug === "string")
    .map((glyph) => [glyph.slug.replace(/(?<=[a-z]{2})(\d)/g, "-$1").replace(/-icon$/, ""), glyph]),
);

export function UiIcon({ component, style }: { component: UiComponent; style?: CSSProperties }) {
  const Glyph = UI_GLYPHS.get(String(component.name));
  return Glyph ? <Glyph data-ui-component={component.id} size={16} strokeWidth={1.8} style={style} className="shrink-0" /> : null;
}

export function UiDivider({ component, style }: { component: UiComponent; style?: CSSProperties }) {
  return component.axis === "vertical"
    ? <div data-ui-component={component.id} role="separator" aria-orientation="vertical" style={style} className="mx-1 min-h-[18px] w-px shrink-0 self-stretch bg-ink/[0.12]" />
    : <div data-ui-component={component.id} role="separator" style={style} className="my-1 h-px shrink-0 bg-ink/[0.12]" />;
}

function BadgeFace({ component }: { component: UiComponent }) {
  const label = text(component, "text");
  const color = text(component, "color") ?? "secondary";
  const variant = text(component, "variant") ?? "soft";
  if (variant === "dot") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-label text-ink-secondary">
        <span aria-hidden="true" className={cn("size-[7px] shrink-0 rounded-full", BADGE_DOT[color])} />
        <span dir="auto">{label}</span>
      </span>
    );
  }
  return (
    <span
      dir="auto"
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full font-medium", BADGE_SIZE[text(component, "size") ?? "md"],
        variant === "solid" ? BADGE_SOLID[color] : BADGE_INK[color],
        variant === "outline" && "shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_45%,transparent)]",
        variant === "soft" && "bg-[color:color-mix(in_srgb,currentColor_13%,transparent)]",
      )}
    >
      {label}
    </span>
  );
}

export function UiBadge({ component, style }: { component: UiComponent; style?: CSSProperties }) {
  return <div data-ui-component={component.id} style={style} className="flex shrink-0"><BadgeFace component={component} /></div>;
}

export function UiProgress({ component, style }: { component: UiComponent; style?: CSSProperties }) {
  const percent = Math.round(Number(component.value) * 100);
  const label = text(component, "label");
  return (
    <div data-ui-component={component.id} style={style} className="min-w-0">
      <Progress value={percent} label={t("widget.progress")} valueText={label && `${percent}%, ${label}`} size="list" />
      <div className="mt-2 flex items-baseline justify-between gap-3 text-label">
        <span className="tabular-nums text-ink-secondary">{percent}%</span>
        {label && <span dir="auto" className="min-w-0 truncate text-ink-tertiary">{label}</span>}
      </div>
    </div>
  );
}

export function UiMarkdown({ component, style }: { component: UiComponent; style?: CSSProperties }) {
  return (
    <div data-ui-component={component.id} style={style} className={MARKDOWN}>
      <ChatMarkdown text={text(component, "text") ?? ""} />
    </div>
  );
}

export function UiCodeBlock({ component, style }: { component: UiComponent; style?: CSSProperties }) {
  return (
    <div data-ui-component={component.id} style={style} className="min-w-0 [&>.chat-code-block]:my-0">
      <CodeBlock code={text(component, "code") ?? ""} lang={text(component, "language") ?? ""} />
    </div>
  );
}

const IMAGE_SIZE: Record<string, string> = {
  icon: "size-6 rounded-md",
  avatar: "size-10 rounded-full",
  smallFeature: "w-24 rounded-field",
};
const FIT: Record<string, CSSProperties["objectFit"]> = { contain: "contain", cover: "cover", fill: "fill", none: "none", scaleDown: "scale-down" };

const FAILED = "flex w-full flex-col items-center justify-center gap-1 rounded-xl bg-inset p-3 text-center text-small text-danger";

/** Security: a remote image waits for a click; mounting it would request whatever address the bot wrote. */
export function UiImage({ component, style, allowed, allow }: { component: UiComponent; style?: CSSProperties; allowed: boolean; allow(): void }) {
  const [failed, setFailed] = useState(false);
  const url = String(component.url);
  const description = text(component, "description");
  if (!allowed) {
    return (
      <div data-ui-component={component.id} style={style} className="flex min-w-0">
        <Pressable
          title={t("attach.externalHidden")}
          aria-label={description ? `${t("attach.loadImage")}: ${description}` : t("attach.loadImage")}
          onClick={allow}
          className="flex min-h-[88px] w-full max-w-full flex-col items-center justify-center gap-1 rounded-xl bg-inset px-3 py-3 text-center text-small text-ink-secondary hover:text-ink"
        >
          <ImageOff aria-hidden="true" size={18} className="shrink-0" />
          <span>{t("attach.externalHidden")}</span>
          <span className="font-medium text-ink underline decoration-ink/30 underline-offset-2">{t("attach.loadImage")}</span>
        </Pressable>
      </div>
    );
  }
  if (failed) {
    return (
      <div data-ui-component={component.id} style={style} role="img" aria-label={t("uiCard.image.failed")} className={cn(FAILED, "min-h-[88px]")}>
        <ImageOff aria-hidden="true" size={18} className="shrink-0" />
        <span>{t("uiCard.image.failed")}</span>
      </div>
    );
  }
  return (
    <img
      data-ui-component={component.id}
      src={url}
      alt={description ?? ""}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailed(true)}
      style={{ ...style, objectFit: FIT[String(component.fit ?? "cover")] }}
      className={cn("block max-w-full shrink-0", IMAGE_SIZE[String(component.variant)] ?? "w-full rounded-xl", component.variant === "smallFeature" && "aspect-square")}
    />
  );
}

function useMediaLoadedOnPlay<T extends HTMLMediaElement>() {
  const ref = useRef<T>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const toggle = () => {
    const media = ref.current;
    if (!media) return;
    if (media.paused) void media.play().catch(() => setPlaying(false));
    else media.pause();
  };
  const events = {
    ref,
    preload: "none",
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onEnded: () => setPlaying(false),
    onTimeUpdate: () => setTime(ref.current?.currentTime ?? 0),
    onLoadedMetadata: () => setDuration(Number.isFinite(ref.current?.duration) ? ref.current!.duration : 0),
    onError: () => setFailed(true),
  } as const;
  return { ref, playing, time, duration, failed, toggle, events };
}

const MEDIA_KEY = "flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-white/12";

export function UiVideo({ component, style, imagesAllowed }: { component: UiComponent; style?: CSSProperties; imagesAllowed: boolean }) {
  const media = useMediaLoadedOnPlay<HTMLVideoElement>();
  const [started, setStarted] = useState(false);
  const poster = imagesAllowed || started ? text(component, "posterUrl") : undefined;
  if (media.failed) {
    return (
      <div data-ui-component={component.id} style={style} role="img" aria-label={t("uiCard.video.failed")} className={cn(FAILED, "aspect-video gap-1.5")}>
        <CircleAlert aria-hidden="true" size={18} className="shrink-0" />
        <span>{t("uiCard.video.failed")}</span>
      </div>
    );
  }
  const play = () => {
    setStarted(true);
    media.toggle();
  };
  const label = media.playing ? t("uiCard.media.pause") : t("uiCard.media.play");
  return (
    <div data-ui-component={component.id} style={style} className="min-w-0 overflow-hidden rounded-xl bg-black text-white">
      <div className="relative">
        <video {...media.events} src={String(component.url)} poster={poster} playsInline onClick={play} className="block aspect-video w-full bg-black" />
        {!started && (
          <Pressable
            aria-label={t("uiCard.media.play")}
            onClick={play}
            className="absolute left-1/2 top-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-black hover:opacity-90"
          >
            <Play aria-hidden="true" size={18} fill="currentColor" className="ms-0.5" />
          </Pressable>
        )}
      </div>
      <div className="flex h-9 items-center gap-2 px-1.5">
        <Pressable aria-label={label} onClick={play} className={MEDIA_KEY}>
          {media.playing ? <Pause aria-hidden="true" size={14} fill="currentColor" /> : <Play aria-hidden="true" size={14} fill="currentColor" />}
        </Pressable>
        <span className="shrink-0 text-label tabular-nums text-white/68">{clock(media.time)} / {clock(media.duration)}</span>
        <span aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-white/18">
          <span className="block h-full bg-white" style={{ width: `${media.duration ? Math.min(100, (media.time / media.duration) * 100) : 0}%` }} />
        </span>
        <Pressable aria-label={t("uiCard.video.fullScreen")} onClick={() => void media.ref.current?.requestFullscreen?.().catch(() => {})} className={MEDIA_KEY}>
          <Maximize2 aria-hidden="true" size={14} />
        </Pressable>
      </div>
    </div>
  );
}

const BARS = 36;

export function UiAudioPlayer({ component, style }: { component: UiComponent; style?: CSSProperties }) {
  const media = useMediaLoadedOnPlay<HTMLAudioElement>();
  const url = String(component.url);
  const name = text(component, "description");
  const bars = useMemo(() => decorativeBars(url, BARS, (level) => 10 + level * 14), [url]);
  const progress = media.duration ? media.time / media.duration : 0;
  const label = media.playing
    ? name ? t("uiCard.media.pauseNamed", { name }) : t("uiCard.media.pause")
    : name ? t("uiCard.media.playNamed", { name }) : t("uiCard.media.play");
  return (
    <div data-ui-component={component.id} style={style} className="flex h-8 min-w-0 items-center rounded-full bg-ink/[0.08] pe-3">
      <audio {...media.events} src={url} />
      <IconButton label={label} size="tight" onClick={media.toggle} disabled={media.failed} className="ms-1.5 me-1">
        {media.playing ? <Pause aria-hidden="true" size={14} fill="currentColor" /> : <Play aria-hidden="true" size={14} fill="currentColor" />}
      </IconButton>
      <span aria-hidden="true" className="me-2.5 h-8 w-[0.5px] shrink-0 bg-ink/[0.06]" />
      {media.failed ? (
        <span className="min-w-0 flex-1 truncate text-label text-danger">{t("uiCard.audio.failed")}</span>
      ) : (
        <BareSlider
          label={t("uiCard.media.seek")}
          max={media.duration || 1}
          step={0.1}
          value={Math.min(media.time, media.duration)}
          valueText={clock}
          disabled={!media.duration}
          onValueChange={(at) => { if (media.ref.current) media.ref.current.currentTime = at; }}
          className="me-2.5 min-w-0 flex-1"
        >
          <span className="block h-8 w-full"><Waveform bars={bars} progress={progress} className="overflow-hidden" /></span>
        </BareSlider>
      )}
      <span className="shrink-0 text-label tabular-nums text-ink-secondary">{clock(media.playing || media.time > 0 ? media.time : media.duration)}</span>
    </div>
  );
}
