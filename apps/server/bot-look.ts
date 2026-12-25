import { DEFAULT_BOT_BODY, type MascotBodyId } from "../../packages/shared/body-migration.ts";
import { TAKO_BODY_IDS, TAKO_LOOK_IDS, type TakoBodyId, type TakoLookId } from "../../packages/shared/tako-looks.ts";
import { TAKO_COLOR_NAMES, type TakoColor } from "../../packages/shared/wire.ts";

export const STARTER_COLORS: readonly TakoColor[] = TAKO_COLOR_NAMES.filter((color) => color !== "silver" && color !== "chrome");
const ROTATION: readonly TakoColor[] = ["green", "blue", "red", "orange", "purple", "cyan", "pink", "yellow", "teal", "coral"];

/** The colour of the bot made `index`-th when nothing else picks one. */
export const rotationColor = (index: number): TakoColor => ROTATION[index % ROTATION.length]!;

const pick = <T>(pool: readonly T[], random: () => number): T => pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;

export function freshLook(
  bots: ReadonlyArray<{ color: TakoColor }>,
  random: () => number = Math.random,
): { color: TakoColor; mascotBody: MascotBodyId; look: TakoLookId; takoBody: TakoBodyId } {
  const unworn = STARTER_COLORS.filter((color) => !bots.some((bot) => bot.color === color));
  return { color: pick(unworn.length ? unworn : STARTER_COLORS, random), mascotBody: DEFAULT_BOT_BODY, look: pick(TAKO_LOOK_IDS, random), takoBody: pick(TAKO_BODY_IDS, random) };
}
