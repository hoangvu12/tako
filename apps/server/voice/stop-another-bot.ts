import type { createAnswerAs } from "../answer-as.ts";
import type { RequestAuth } from "../request-auth.ts";

export interface OtherBot { id: string; name: string; chatsAtWork: readonly string[] }

export function createStopAnotherBot(answer: ReturnType<typeof createAnswerAs>["answer"]) {
  return async (auth: RequestAuth, { id, chatsAtWork }: OtherBot): Promise<boolean> => {
    const answers = await Promise.all(chatsAtWork.map((threadId) => answer(auth, {
      method: "POST",
      path: `/api/bots/${encodeURIComponent(id)}/interrupt`,
      body: { type: "application/json", bytes: Buffer.from(JSON.stringify({ threadId })) },
    })));
    return answers.every(({ status }) => status === 200);
  };
}
