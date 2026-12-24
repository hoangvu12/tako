/** Whether connected apps may call Tako at a public address of its own, and what is still missing for that. */
export interface InstantEvents {
  on: boolean;
  /** Where apps call, without the secret path each routine adds to it. */
  address: string | null;
  /** Tailscale's page where its owner allows public addresses, once. */
  allowAt: string | null;
  trouble: string | null;
  /** When Home last started or woke up: what apps sent shortly before that may be lost. */
  backAt: number;
}
