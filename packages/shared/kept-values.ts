export interface KeptValue {
  id: string;
  of: "setting" | "contact" | "mailbox" | "key";
  name: string;
  entry: string;
  from: string;
  at: number;
  value?: unknown;
}
