/** A circle of the rail: a place the window can show, by its saved id (`local` for this computer). Names, colours and
 * states only: never an address. */
export interface RailPlace {
  id: string;
  name: string;
  color: import("./place-look.mjs").PlaceColor | null;
  /** This computer, a Cloud of the person's own (My Cloud included), a team's Cloud, a server they connected by hand, or an
   * account signed in here with no place of its own to show. */
  kind: "computer" | "cloud" | "team" | "server" | "account";
  /** With several accounts signed in here: which group it is in (a divider stands between groups). None with one account. */
  group?: string;
  /** With several accounts signed in here: the address of the account it belongs to. Only the rail's own page gets this. */
  email?: string;
  /** Its account's sign-in has ended: a click asks for the emailed code. */
  signIn?: true;
  /** False while there is nothing to open yet (a Cloud being made, with no address). */
  opens: boolean;
  active?: true;
  /** Being set up, 0 to 1 (0 while it waits for its payment). */
  progress?: number;
  /** Waiting for its payment. */
  waiting?: true;
  /** Something needs the person there: a line in that place's inbox, or a payment problem on a Cloud they own. */
  attention?: true;
  /** A server or computer of the person's own that signed in with their account. */
  server?: true;
  /** Not heard from in the last few minutes. */
  offline?: true;
  /** When the Admin last heard from it (ms). */
  lastSeenAt?: number;
  /** Signed in, but only reachable on its own network: nothing to open from here. */
  ownNetwork?: true;
  /** Signed in and reachable, but not connected to this app yet: a click shows how to connect it. */
  pairs?: true;
  /** It runs an older release than the newest the Admin names: time to update it. */
  update?: { version: string; latest: string };
  /** Its colour is changed from the rail (a right-click on its circle): the swatch it shows, and why only its admins or a
   * sign-in may change it, if so. None for a Cloud still being made. */
  paint?: { swatch: import("./cloud-list.mjs").CloudSwatch | null; locked?: "member" | "signed-out" };
  /** A Cloud of the person's own that has ended (or stopped): it opens its own screen, never its address. */
  ended?: true;
  /** Its owner may take this Cloud off their list (it ended, or was never paid for): its menu offers Remove from list. */
  removable?: true;
  /** A server connected by hand: Remove from list forgets it on this computer (this app signs out of it there). */
  forget?: true;
  /** A server of the person's own, theirs alone by its own word, that this computer's bots may move to: its menu offers
   * Make … my home. */
  makeHome?: true;
}
/** ＋'s choices here: pasting a server's pairing link, typing its address on this computer's Settings; `account`: Add
 * another account (the rail's own page runs that sign-in). */
export interface RailAddChoices { link: boolean; address: boolean; account?: boolean }
export interface RailState { places: RailPlace[]; add: RailAddChoices }
export declare const RAIL_MIN_PLACES: number;
/** main's own circles: each as the page sees it, plus the Cloud main acts on for it (never sent to a page). */
export declare function railPlaces(input: { saved: { environments: any[]; activeId: string }; home?: string | null; mine?: string | null; state?: unknown; offers?: (entry: any) => boolean }): Array<RailPlace & { cloudId?: string }>;
