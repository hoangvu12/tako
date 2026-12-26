let server: string | null = null;

export function pageServer(): string | null {
  return server;
}

export function notePageServer(id: string | null): void {
  server = id;
}
