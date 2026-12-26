import { createContext } from "react";

export const ActiveConnection = createContext<string | null>(null);

export const outboxKey = (connection: string) => `tako.mobile.outbox.${connection}` as const;
