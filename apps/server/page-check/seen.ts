export const PICTURE_HEIGHT = 1_400;

export const FULL_SCREEN_CORNER = 44, FULL_SCREEN_BUTTON = 36;

export interface PageProblem {
  kind: "script" | "console" | "load" | "blocked" | "shell";
  text: string;
}

export interface SeenAt {
  width: number;
  scheme: "light" | "dark";
  height: number;
  problems: PageProblem[];
  tooWide: Array<{ what: string; over: number }>;
  underFullScreen: string;
  wordsUnderFullScreen: string;
  followsWindow: boolean;
  stillLoading: boolean;
}

export type Look = { ok: true; picture: string; seen: SeenAt[] } | { ok: false; why: string };
