export type MobileSheet =
  | { kind: "profile"; id: string }
  | { kind: "computer"; botId: string }
  | { kind: "settings"; page?: string }
  | { kind: "notifications" }
  | { kind: "search" }
  | { kind: "create" }
  | { kind: "routines"; botId?: string }
  | { kind: "vault" };

export type OpenSheet = (sheet: MobileSheet) => void;
