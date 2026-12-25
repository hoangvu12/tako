import type { CardHeight } from "../view";

const TILE = 335;
const VERDICT = 26;

export const height: CardHeight<"shopping"> = ({ verdict }) => TILE + (verdict ? VERDICT : 0);
