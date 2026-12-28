import type { UpdateCheck } from "../../../../../packages/shared/server-update";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const SERVER_LOOKS_FOR_RELEASES_EVERY_MS = 60 * 60_000;

const UPDATE_CHECK: Read<UpdateCheck> = {
  path: "/api/updates/check",
  due: { afterMs: SERVER_LOOKS_FOR_RELEASES_EVERY_MS },
  answer: (body) => body as UpdateCheck,
  alwaysOfThisServer: true,
};

const SERVER_DESCRIPTION: Read<unknown> = {
  path: "/.well-known/tako/environment",
  due: { afterMs: SERVER_LOOKS_FOR_RELEASES_EVERY_MS },
  answer: (body) => body,
  alwaysOfThisServer: true,
};

export const useUpdateCheck = (isWanted: boolean): Shown<UpdateCheck> => useRead(isWanted ? UPDATE_CHECK : null);
export const useServerDescription = (isWanted: boolean): Shown<unknown> => useRead(isWanted ? SERVER_DESCRIPTION : null);
