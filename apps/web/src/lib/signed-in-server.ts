const listeners = new Set<() => void>();
let signedInWith: string | undefined;

export function noteSignedInWith(token: string | undefined): void {
  if (token === signedInWith) return;
  signedInWith = token;
  for (const listener of listeners) listener();
}

export function onAnotherServer(listener: () => void): void {
  listeners.add(listener);
}
