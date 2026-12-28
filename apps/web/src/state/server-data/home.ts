import { THIS_DEVICE } from "@/lib/device-facts";
import type { HomeView } from "../../../../../packages/shared/home";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

const HOME: Read<HomeView> = {
  path: "/api/home",
  due: { on: ["home", "devices"] },
  answer: (body) => snapshotArrays(body as HomeView, "devices"),
  alwaysOfThisServer: true,
};

export const useHome = (): string | null | undefined => useRead(HOME).value?.home;

export const sendHome = (home: string, confirm: string | undefined): Promise<HomeView> =>
  sendTo(THIS_DEVICE, { path: "/api/home", method: "PUT", body: { home, confirm } });
