import type { Bot } from "../store";
import type { Read } from "./read";
import { useRead } from "./use-read";

export function useReadAhead<Answer>({ device: anotherDevice }: Pick<Bot, "device">, read: Read<Answer> | null): void {
  useRead(anotherDevice ? null : read);
}
