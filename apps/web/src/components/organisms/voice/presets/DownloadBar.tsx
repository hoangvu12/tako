import { Progress } from "@/components/atoms/Progress";

export const megabytes = (bytes: number): string => String(Math.round(bytes / 1_000_000));

export function DownloadBar({ received, whole, says }: { received: number; whole: number; says: string }) {
  const done = whole > 0 ? Math.min(100, Math.round((received / whole) * 100)) : 0;
  return <Progress value={done} label={says} className="w-24 max-sm:ms-[42px] max-sm:flex-1" />;
}
