import { YOUR_COMPUTER_TOOL } from "../../../packages/shared/your-computer.ts";

type Card = { requestId?: string; tool?: string; answered?: string; dismissed?: boolean; title?: string; subtitle?: string };

const post = (url: string, body: object, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

export async function signInAsPerson(base: string): Promise<{ authorization: string }> {
  const { code } = await (await post(`${base}/api/auth/pairing`, { label: "The person", scopes: ["admin", "client"] })).json() as { code: string };
  const { token } = await (await post(`${base}/api/auth/pair`, { code, label: "The person" })).json() as { token: string };
  return { authorization: `Bearer ${token}` };
}

export async function openYourComputerCard(base: string, threadId: string, timeoutMs = 20_000): Promise<Card> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const response = await fetch(`${base}/api/threads/${threadId}/messages?limit=200`);
    const body = await response.json().catch(() => ({})) as { messages?: Array<{ card?: Card }> };
    const card = body.messages?.map((message) => message.card).find((one) =>
      one?.tool === YOUR_COMPUTER_TOOL && one.requestId && !one.answered && !one.dismissed);
    if (card) return card;
    if (Date.now() >= end) throw new Error(`no open use-your-computer card in ${threadId}`);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

export async function answerYourComputer(base: string, threadId: string, answer: "chat" | "deny" = "chat"): Promise<void> {
  const { requestId } = await openYourComputerCard(base, threadId);
  const response = await post(`${base}/api/threads/${threadId}/respond`, { requestId, behavior: answer === "deny" ? "deny" : "allow" }, await signInAsPerson(base));
  if (!response.ok) throw new Error(`answering the use-your-computer card failed: ${response.status} ${await response.text()}`);
}

export async function alwaysAllowBotsOn(servers: ReadonlyArray<{ url: string; id: string }>): Promise<void> {
  for (const { url, id } of servers) {
    const response = await fetch(`${url}/api/computer-use/${id}`, { method: "PUT", headers: { "content-type": "application/json", ...await signInAsPerson(url) }, body: JSON.stringify({ may: "always" }) });
    if (!response.ok) throw new Error(`setting ${id} to Always allow failed: ${response.status} ${await response.text()}`);
  }
}
