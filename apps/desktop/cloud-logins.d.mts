export type HandoffWhat = { kind: "1password" } | { kind: "login"; id: string };

interface PrivateProcess { postMessage(message: unknown): void }

export function botsOnCloud(bots: unknown, cloudBotIds: ReadonlySet<string>): "all" | string[];
export function createLoginHandoffClient(options?: { timeoutMs?: number; randomId?: () => string }): {
  request(proc: PrivateProcess | null | undefined, what: HandoffWhat): Promise<{
    onePassword?: { token: string; grants: Record<string, unknown> }; login?: Record<string, unknown>;
    connection?: Record<string, any>; digest?: string; share?: { code: string }; release?: { released?: true; changed?: true };
    secrets?: Record<string, string>;
  }>;
  receive(proc: unknown, message: unknown): boolean;
};
