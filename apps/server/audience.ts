// The audience rule of a Team Cloud (docs/team-cloud.md). Everything stored carries an audience: `team` (everyone)
// or `member:<person>` (that person only: an Admin is no exception). A turn reads
// only inputs whose audience includes everyone who will see its answer, and writes only into its own audience. On a My
// Cloud one person uses everything, so every audience there is the team's and nothing here changes what that Cloud does.
export type Audience = "team" | `member:${string}`;

export const TEAM_AUDIENCE: Audience = "team";
const ID = /^[\w-]{1,200}$/;

export function memberAudience(person: string): Audience {
  return `member:${person}`;
}

export function parseAudience(value: unknown): Audience | null {
  if (value === "team") return "team";
  if (typeof value !== "string") return null;
  const match = /^member:[\w-]{1,200}$/.test(value);
  return match ? (value as Audience) : null;
}

export function audienceMember(audience: Audience): string | null {
  return audience.startsWith("member:") ? audience.slice("member:".length) : null;
}

/** The read rule: an input reaches a turn only when everyone who sees the turn's answer may see the input. The team's
 * things reach every turn; a member's only that member's own. */
export function mayRead(input: Audience, turn: Audience): boolean {
  return input === "team" || input === turn;
}

/** The write rule: a turn writes into its own audience, never a wider or another one. */
export function writesInto(turn: Audience): Audience {
  return turn;
}

/** Whether one person may see something of this audience: the team's, and
 * their own (`viewer` is their person key; null for a session that has none). A person's private chat is theirs alone: no role, an Admin's or the Owner's, sees another person's. */
export function audienceIncludes(audience: Audience, viewer: string | null): boolean {
  if (audience === "team") return true;
  return viewer !== null && audienceMember(audience) === viewer;
}

/** Where a bot's memory for an audience lives: the bot's own folder is the team's layer; a member's layer
 * is a sibling folder (never inside the bot's folder, which every turn of that bot can read). */
export function layerId(botId: string, audience: Audience): string {
  if (audience === "team") return botId;
  return `${botId}--member-${audienceMember(audience)}`;
}

const LAYER = /^([\w-]+?)--member-([\w-]+)$/;

export function isLayerId(id: string): boolean {
  return LAYER.test(id);
}

/** The bot a layer belongs to; a bot's own id as it is. */
export function baseBotId(id: string): string {
  const match = LAYER.exec(id);
  return match ? match[1]! : id;
}

export function layerAudience(id: string): Audience {
  const match = LAYER.exec(id);
  return match ? memberAudience(match[2]!) : "team";
}

/** A conversation's audience from who opened it: a person's conversation with a
 * bot is theirs; the bot's main chat, and a conversation nobody or a marker (nobody, outside) opened, is the team's. */
export function threadAudienceFrom(input: { starter: string | undefined; markers: ReadonlySet<string> }): Audience {
  const starter = input.starter;
  if (!starter || !ID.test(starter) || input.markers.has(starter)) return "team";
  return memberAudience(starter);
}
