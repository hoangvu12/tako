const EVERY_SIGN_IN_ALLOWS: ReadonlySet<string> = new Set(["openid", "email", "profile", "offline_access", "user.read"]);

export const wordsOf = (scopes: readonly string[]): string[] => scopes.flatMap((scope) => scope.split(/[\s,]+/u)).filter(Boolean);

const withoutAddress = (scope: string) => scope.slice(scope.lastIndexOf("/") + 1).toLowerCase();

export function allowsSomeOf(asked: readonly string[], granted: unknown): boolean {
  if (typeof granted !== "string") return true;
  const allowed = new Set(wordsOf([granted]).map(withoutAddress));
  return wordsOf(asked).map(withoutAddress).some((scope) => !EVERY_SIGN_IN_ALLOWS.has(scope) && allowed.has(scope));
}
