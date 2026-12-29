import { PAGE_HEIGHT } from "../../../packages/shared/app-frame/page-height.ts";
import { FULL_SCREEN_CORNER, PICTURE_HEIGHT, type Look, type PageProblem, type SeenAt } from "./seen.ts";

const PROBLEM: Record<PageProblem["kind"], string> = {
  script: "Script error", console: "console.error", load: "Did not load", blocked: "Blocked by the sandbox", shell: "The page shows this instead of its content",
};

function sizeLine(place: string, { width, scheme, height, followsWindow, stillLoading, tooWide, underFullScreen, wordsUnderFullScreen }: SeenAt): string {
  return [
    `${place}: ${width} px wide, ${scheme}, content ${height} px high.`,
    ...(height < 40 ? ["Almost nothing in it takes up height, so the person sees a thin strip."] : []),
    ...tooWide.map(({ what, over }) => `${what} is ${over} px too wide.`),
    ...(underFullScreen ? [`${underFullScreen} is in the top right ${FULL_SCREEN_CORNER} px, where the chat puts its full-screen button.`] : []),
    ...(wordsUnderFullScreen && !underFullScreen ? [`The full-screen button covers the end of “${wordsUnderFullScreen}”; shorten or wrap it.`] : []),
    ...(height > PAGE_HEIGHT.most ? [`The chat shows ${PAGE_HEIGHT.most} px of it at once; the rest scrolls inside it.`] : []),
    ...(followsWindow ? ["Its height follows the window's (vh or 100%), so the chat keeps it at this height and the rest scrolls inside it."] : []),
    ...(stillLoading ? ["It had not finished loading; a script in it may be stuck."] : []),
  ].join(" ");
}

export function checkText(pageId: string, look: Look, appId?: string): string {
  const next = `To show it, call show_html with page_id "${pageId}"${appId ? ` and app_id "${appId}"` : ""}; to repair it, send page_id, edits and check again.`;
  if (!look.ok) return `Not checked: ${look.why}. The person has not seen the page. ${next}`;
  const problems = [...new Set(look.seen.flatMap((seen) => seen.problems.map(({ kind, text }) => `${PROBLEM[kind]}: ${text}`)))];
  return [
    `Checked; the person has not seen the page. The picture shows it in the chat (left) and on a phone (right).`,
    sizeLine("Chat", look.seen[0]!),
    sizeLine("Phone", look.seen[1]!),
    ...(look.seen.some(({ height }) => height > PICTURE_HEIGHT) ? [`The picture stops at ${PICTURE_HEIGHT} px; the chat shows more.`] : []),
    ...(problems.length || look.seen.some(({ stillLoading }) => stillLoading) ? problems : ["No errors."]),
    next,
  ].join("\n");
}
