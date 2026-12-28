import { Mic, Monitor } from "@/icons";
import { cn } from "@/lib/cn";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import { CodexMark, GeminiMark, GrokMark, GroqMark } from "@/components/atoms/icons/ProviderIcons";
import type { ServiceId } from "./services";

function Mark({ id, size }: { id: ServiceId; size: number }) {
  switch (id) {
    case "gemini": return <GeminiMark size={size} />;
    case "openai": return <CodexMark size={size} className="text-ink" />;
    case "xai": return <GrokMark size={size} className="text-ink" />;
    case "groq": return <GroqMark size={size} />;
    case "local": return <Monitor size={size} className="text-ink-secondary" aria-hidden="true" />;
    case "elevenlabs": {
      const mask = `url("${appLogo("elevenlabs")!.src}") center / contain no-repeat`;
      return <span aria-hidden="true" className="block bg-ink" style={{ width: size, height: size, mask, WebkitMask: mask }} />;
    }
    case "deepgram":
    case "assemblyai":
      return <img src={appLogo(id)!.src} alt="" width={size} height={size} className="block" />;
    default: return <Mic size={size} className="text-ink-secondary" aria-hidden="true" />;
  }
}

export function ServiceLogo({ id, size = 20 }: { id: ServiceId; size?: number }) {
  return <span className="flex size-6 shrink-0 items-center justify-center"><Mark id={id} size={size} /></span>;
}

export function ServiceTile({ id, large = false }: { id: ServiceId; large?: boolean }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center bg-ink/[0.06]", large ? "size-10 rounded-[10px]" : "size-[30px] rounded-lg")}>
      <Mark id={id} size={large ? 24 : 18} />
    </span>
  );
}
