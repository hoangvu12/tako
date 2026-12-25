export const PLAIN_PLACEHOLDER_REFUSAL =
  "Not run: this command holds a ⟦tako:…⟧ placeholder but does not go through tako-secret, so the program would get the placeholder text instead of the secret. Run it again as tako-secret <command>.";

export const SHAPED = /⟦tako:[^⟧]{0,200}⟧/gu;

export function plainPlaceholder(command: unknown): boolean {
  return typeof command === "string" && command.includes("⟦tako:") && !/(^|[\s;&|(])tako-secret(\.cmd)?(\s|$)/.test(command);
}
