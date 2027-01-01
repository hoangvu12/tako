export class WebAddress {
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  async takes(text: string, deliveryNumber?: string): Promise<boolean> {
    return (await fetch(this.#url, { method: "POST", headers: { "content-type": "application/json", ...(deliveryNumber ? { "x-github-delivery": deliveryNumber } : {}) }, body: JSON.stringify({ text }) })).ok;
  }

  isMistyped(): WebAddress {
    return new WebAddress(this.#url.replace(/.$/, (last) => last === "A" ? "Q" : "A"));
  }
}
