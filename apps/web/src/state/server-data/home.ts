import { THIS_DEVICE } from "@/lib/device-facts";
import type { HomePlan } from "../../../../../packages/shared/device-move";
import type { HomeView } from "../../../../../packages/shared/home";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const HOME: Read<HomeView> = {
  path: "/api/home",
  due: { on: ["home", "devices"] },
  answer: (body) => snapshotArrays(body as HomeView, "devices"),
  alwaysOfThisServer: true,
};

const planFor = (home: string): Read<HomePlan> => ({
  path: `/api/home/plan?home=${home}`,
  due: { on: ["routine", "webhook", "waits", "home", "devices"] },
  answer: (body) => snapshotArrays(body as HomePlan, "staysBehind"),
  alwaysOfThisServer: true,
});

export const useHomeView = (): Shown<HomeView> => useRead(HOME);
export const useHome = (): string | null | undefined => useHomeView().value?.home;
export const useWaitsForAYes = (home: string | null | undefined): boolean => Boolean(useRead(home ? planFor(home) : null).value?.confirm);

export function useHomeAsSaved(): () => Promise<void> {
  const answers = useKeptAnswers();
  return () => makeDueOn(answers, "home");
}

export const sendHome = (home: string, confirm: string | undefined): Promise<HomeView> =>
  sendTo(THIS_DEVICE, { path: "/api/home", method: "PUT", body: { home, confirm } });
