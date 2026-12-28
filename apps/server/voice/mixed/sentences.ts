import { wordsIn } from "../words.ts";

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: "sentence" });
const NO_MORE_TEXT_MS = 80;
const ENDS_AT_ONCE = /[。！？]$/u;
const MAY_HAVE_ENDED = /(?:[^\d\s][.]|[!?…؟।])["'”’)\]]*\s*$/u;
const ENDS_IN_AN_ABBREVIATION = /(?:^|[\s("'])(?:Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|vs|e\.g|i\.e|\p{Lu})\.\s*$/u;

export interface SentenceCutter {
  write(text: string): void;
  end(): void;
  drop(): string;
}

export function cutIntoSentences(onSentence: (sentence: string) => void): SentenceCutter {
  let unfinished = "", noMoreText: ReturnType<typeof setTimeout> | undefined;

  const hand = (sentence: string) => { if (wordsIn(sentence).length) onSentence(sentence.trim()); };
  const end = () => {
    clearTimeout(noMoreText);
    const last = unfinished;
    unfinished = "";
    hand(last);
  };

  return {
    end,
    write(text) {
      clearTimeout(noMoreText);
      const sentences: string[] = [];
      for (const { segment } of SEGMENTER.segment(unfinished + text)) {
        if (ENDS_IN_AN_ABBREVIATION.test(sentences.at(-1) ?? "")) sentences.push(sentences.pop()! + segment);
        else sentences.push(segment);
      }
      unfinished = sentences.pop() ?? "";
      sentences.forEach(hand);
      if (ENDS_AT_ONCE.test(unfinished)) return end();
      if (MAY_HAVE_ENDED.test(unfinished) && !ENDS_IN_AN_ABBREVIATION.test(unfinished)) noMoreText = setTimeout(end, NO_MORE_TEXT_MS);
    },
    drop() {
      clearTimeout(noMoreText);
      return unfinished.trim();
    },
  };
}
