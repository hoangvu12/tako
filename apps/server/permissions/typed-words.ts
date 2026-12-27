const KEPT_FIELDS = 12;
const KEPT_CHARS = 1_000;

export class TypedWords {
  #fields = new Map<string, string>();

  typed(field: string, text: unknown): void {
    this.#fields.delete(field);
    this.#fields.set(field, String(text).slice(0, KEPT_CHARS));
    if (this.#fields.size > KEPT_FIELDS) this.#fields.delete(this.#fields.keys().next().value!);
  }

  forget(): void {
    this.#fields.clear();
  }

  all(): Record<string, string> {
    return Object.fromEntries(this.#fields);
  }
}
