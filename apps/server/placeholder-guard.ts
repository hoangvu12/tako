export const PLAIN_PLACEHOLDER_REFUSAL =
  "Not run: this command holds a ⟦dusk:…⟧ placeholder but does not go through tako-secret, so the program would get the placeholder text instead of the secret. Run it again as tako-secret <command>.";

export const PLACEHOLDER_VALUES_ENV = "DUSK_PLACEHOLDER_VALUES";

export const SHAPED = /⟦dusk:[^⟧]{0,200}⟧/gu;

export function plainPlaceholder(command: unknown): boolean {
  return typeof command === "string" && command.includes("⟦dusk:") && !/(^|[\s;&|(])tako-secret(\.cmd)?(\s|$)/.test(command);
}
