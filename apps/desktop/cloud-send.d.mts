export interface CloudSendSession {
  call(method: string, route: string, body?: unknown): Promise<{ status: number; ok: boolean; body: any }>;
  upload(route: string, bytes: Uint8Array, type: string): Promise<{ status: number; ok: boolean; body: any }>;
  close(): Promise<void>;
}

export function createCloudSend(deps: {
  local(route: string, init?: { method?: string }): Promise<Response>;
  cloud: {
    origin(): string | null;
    open(): Promise<CloudSendSession>;
  };
  store: { read(): unknown; write(value: unknown): void };
  bot: string;
}): {
  send(): Promise<unknown>;
  check(): Promise<{ ok: boolean }>;
};
