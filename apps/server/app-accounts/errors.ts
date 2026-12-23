export type AppAccountTrouble = "gone" | "needs-reconnect";

const MESSAGES: Record<AppAccountTrouble, string> = {
  gone: "This account isn't connected any more.",
  "needs-reconnect": "This account has to be connected again.",
};

export class AppAccountError extends Error {
  readonly reason: AppAccountTrouble;

  constructor(reason: AppAccountTrouble) {
    super(MESSAGES[reason]);
    this.reason = reason;
    this.name = "AppAccountError";
  }
}
