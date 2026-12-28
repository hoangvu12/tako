import { apiOf } from "@/lib/device-api";
import { sendTo } from "./changes";
import type { Read } from "./read";
import { useAskedDevice, useRead } from "./use-read";

interface SoulFile { soul: string; revision: string; file: string; drift: boolean; fileText?: string }

const FILES_ON_DISK_SEND_NO_EVENT_MS = 60_000;
const pathOf = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/soul`;

const soulFileOf = (botId: string, isKnownToDiffer: boolean): Read<SoulFile> => ({
  path: pathOf(botId),
  due: { afterMs: FILES_ON_DISK_SEND_NO_EVENT_MS },
  workedOutFrom: String(isKnownToDiffer),
  answer: (body) => body as SoulFile,
});

interface SoulFileShown {
  file: SoulFile | null;
  failed: boolean;
  use(which: "file" | "saved", savedTextOnScreen: string): Promise<void>;
}

export function useSoulFile(botId: string, isKnownToDiffer: boolean): SoulFileShown {
  const device = useAskedDevice();
  const { value: file, failed, askAgain } = useRead(soulFileOf(botId, isKnownToDiffer));
  return {
    file,
    failed,
    use: async (which, savedTextOnScreen) => {
      try {
        const newest = await apiOf(device)<SoulFile>(pathOf(botId));
        const expectedRevision = newest.soul === savedTextOnScreen ? newest.revision : file?.revision;
        await sendTo(device, { path: `${pathOf(botId)}/${which === "file" ? "apply-file" : "discard-file"}`, method: "POST", body: { fileText: file?.fileText, expectedRevision } });
      } finally {
        await askAgain();
      }
    },
  };
}
