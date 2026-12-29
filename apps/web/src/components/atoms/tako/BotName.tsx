import { useId, type CSSProperties, type ReactNode } from "react";
import { BotAvatar, type BotAvatarProps } from "@/components/atoms/Avatar";
import { cn } from "@/lib/cn";
import { MASCOT_INK } from "@/lib/mascot";
import { surfaceInk } from "@/tako/draw";
import { stillTakoMarkup } from "@/tako/engine";
import { standingBox } from "@/tako/room";
import { mascotFaceInk, showsOwnPicture } from "../../../../../../packages/shared/bot-avatar";
import { takoBodyId, takoLookId } from "../../../../../../packages/shared/tako-looks";

type NamedBot = BotAvatarProps["bot"];

const FACE_PX = 18;
const MARGIN = 1.04;
const STACKED = 4;

const edgeAround = (id: string) => `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="1.1"/>`
  + '<feComponentTransfer result="grown"><feFuncA type="linear" slope="8" intercept="-0.3"/></feComponentTransfer><feFlood style="flood-color:var(--face-edge-ink)"/><feComposite in2="grown" operator="in" result="edge"/>'
  + '<feMerge><feMergeNode in="edge"/><feMergeNode in="SourceGraphic"/></feMerge></filter>';

function CloseTako({ bot }: { bot: NamedBot }) {
  const id = `face-${useId().replace(/[^\w-]/g, "")}`, body = takoBodyId(bot.takoBody);
  const { x, y, width, height } = standingBox(body), side = Math.max(width, height) * MARGIN, across = width * MARGIN;
  const paint = { ink: surfaceInk(MASCOT_INK[bot.color]), face: mascotFaceInk(bot.mascotFaceColor), look: takoLookId(bot.look), body };
  return (
    <svg width={(FACE_PX * across) / side} height={FACE_PX} overflow="visible"
      viewBox={`${x + (width - across) / 2} ${y + (height - side) / 2} ${across} ${side}`}
      style={{ "--face-edge": `url(#${id}e)` } as CSSProperties}
      dangerouslySetInnerHTML={{ __html: edgeAround(`${id}e`) + stillTakoMarkup("idle", paint, id) }} />
  );
}

export function NameFace({ bot }: { bot: NamedBot }) {
  return (
    <span aria-hidden="true" className="name-face">
      {showsOwnPicture(bot) ? <BotAvatar bot={bot} size={FACE_PX} animated={false} label="" /> : <CloseTako bot={bot} />}
    </span>
  );
}

function FaceAndWords({ face, words }: { face: ReactNode; words: string }) {
  const [start = ""] = /^\S{0,8}/u.exec(words) ?? [];
  return <><span className="whitespace-nowrap">{face}{start}</span>{words.slice(start.length)}</>;
}

export function BotName({ bot, className, children = bot.name }: { bot: NamedBot; className?: string; children?: ReactNode }) {
  const face = <NameFace bot={bot} />;
  return <span className={cn("bot-name", className)}>{typeof children === "string" ? <FaceAndWords face={face} words={children} /> : <>{face}{children}</>}</span>;
}

export function BotsCounted({ bots, className, children }: { bots: readonly NamedBot[]; className?: string; children: string }) {
  const faces = <span className="name-faces">{bots.slice(0, STACKED).map((bot, index) => <NameFace key={bot.id ?? index} bot={bot} />)}</span>;
  return <span className={cn("bot-name", className)}><FaceAndWords face={faces} words={children} /></span>;
}
