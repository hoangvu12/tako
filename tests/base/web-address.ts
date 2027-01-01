export class WebAddress {
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  async takes(text: string): Promise<boolean> {
    return (await fetch(this.#url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) })).ok;
  }
}
