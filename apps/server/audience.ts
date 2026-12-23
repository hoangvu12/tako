// The audience rule. Everything stored carries an audience: `team` (everyone)
// or `member:<person>` (that person only: an Admin is no exception). A turn reads
// only inputs whose audience includes everyone who will see its answer, and writes only into its own audience. On a My
// Cloud one person uses everything, so every audience there is the team's and nothing here changes what that Cloud does.
export type Audience = "team" | `member:${string}`;

export const TEAM_AUDIENCE: Audience = "team";
const ID = /^[\w-]{1,200}$/;

export function memberAudience(person: string): Audience {
  return `member:${person}`;
}

export function audienceMember(audience: Audience): string | null {
  return audience.startsWith("member:") ? audience.slice("member:".length) : null;
}

/** Whether one person may see something of this audience: the team's, and
 * their own (`viewer` is their person key; null for a session that has none). A person's private chat is theirs alone: no role, an Admin's or the Owner's, sees another person's. */
export function audienceIncludes(audience: Audience, viewer: string | null): boolean {
  if (audience === "team") return true;
  return viewer !== null && audienceMember(audience) === viewer;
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
