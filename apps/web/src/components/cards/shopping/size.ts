import type { CardSize } from "../view";

const TILE = 335;
const VERDICT = 26;

export const size: CardSize<"shopping"> = ({ verdict }) => ({ width: "100%", height: TILE + (verdict ? VERDICT : 0) });
