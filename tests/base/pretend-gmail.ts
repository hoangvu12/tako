import { CALL_BY_HAND, PretendApp } from "./pretend-app.ts";

interface Letter { id: string; at: number; from: string; subject: string; text: string }

const LETTER = ["receiver[]", "bcc[]", "subject", "body"];
const WRITES = { gmail_create_draft: ["changes", ...LETTER, "thread_id"], gmail_send_email: ["changes", ...LETTER] } as const;

export class PretendGmail extends PretendApp {
  readonly #letters: Letter[] = [];

  constructor() {
    super("gmail", { gmail_search_email: ["reads", "from"], ...WRITES });
  }

  receives(letter: Letter): void {
    this.#letters.push(letter);
  }

  get written(): unknown[] {
    return this.got.filter(({ tool }) => tool in WRITES).map(({ tool, input }) => ({ tool, ...input as object }));
  }

  protected override answersTo(tool: string, account: string, input: Record<string, unknown>): unknown {
    if (tool !== CALL_BY_HAND) return super.answersTo(tool, account, input);
    const [what, id] = new URL(String(input.page), "https://gmail.example").pathname.split("/").slice(-2);
    return { status: 200, headers: {}, body: this.#pageOf(account, what === "messages" ? id : undefined, id!) };
  }

  #pageOf(account: string, letter: string | undefined, page: string): unknown {
    if (page === "profile") return { emailAddress: `${account}@example.com` };
    if (!letter) return { messages: this.#letters.map(({ id }) => ({ id, threadId: id })), resultSizeEstimate: this.#letters.length };
    const { id, at, from, subject, text } = this.#letters.find((one) => one.id === letter)!;
    return { id, threadId: id, snippet: text, internalDate: String(at), payload: { headers: [{ name: "From", value: from }, { name: "Subject", value: subject }] } };
  }
}
