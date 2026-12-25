export interface KeptValue {
  id: string;
  of: "setting" | "contact" | "mailbox";
  name: string;
  entry: string;
  from: string;
  at: number;
  value?: unknown;
}
