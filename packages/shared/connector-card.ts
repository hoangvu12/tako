import type { SignedInTogether } from "./connected-apps.ts";

export interface ConnectorCardData {
  /** "mcp": a sign-in to an MCP server; otherwise an app of the list. */
  source?: "mcp";
  /** The app's id, or the MCP server's name. It is validated server-side before every action. */
  slug: string;
  label: string;
  description: string;
  /** The bot's own line for why it needs the app; the card shows it in place of `description`. */
  reason?: string;
  status: "required" | "authorizing" | "connected" | "failed";
  /** Cards created by one agent request resume together after all connect. */
  resumeKey: string;
  /** Account alias supplied by the agent when adding a second account. */
  alias?: string;
  /** The account to sign in to again: signing in replaces its access and keeps its id. */
  account?: string;
  /** The name of the account it was connected with, once `status` is "connected". */
  connectedAs?: string;
  /** What the same sign-in did for other apps of the company, by app id. */
  together?: SignedInTogether;
  error?: string;
  dismissed?: boolean;
  /** A newer card for the same request replaced this one: it is hidden as `dismissed` is, and nothing waits on it. */
  superseded?: boolean;
  resumed?: boolean;
  /** Stop ended the turn this card paused: it offers no action, and a
   * connection made afterwards is kept but continues nothing. */
  stopped?: boolean;
}
