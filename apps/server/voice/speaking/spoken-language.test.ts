import { expect, it } from "vite-plus/test";

import { languageToSpeak } from "./spoken-language.ts";

const KNOWN = ["en", "de", "es", "zh", "vi", "cs", "yue", "fr"];
const TWO_ENGLISH = "You have two meetings and this is the list. What do you want with that?";
const sentence = (text: string, { language = "auto", before = "", likely = ["en"] } = {}) => ({ key: "", voice: "", speed: 1 as const, language, likely, text, before });

it.each([
  ["what the text is written in", sentence("Das ist nicht für eine Person."), "en", "de"],
  ["what was said before, when the text is too short to tell", sentence("Gut.", { before: "Ich bin mit der Liste fertig, und das ist gut." }), "en", "de"],
  ["what this sentence is written in, after a reply in another language", sentence("Ngày mai bạn có hai cuộc họp và một cuộc gọi.", { before: TWO_ENGLISH }), "en", "vi"],
  ["the language around a foreign name", sentence("I sent the mail to Nguyễn Thị Ánh."), "en", "en"],
  ["the picked voice's Czech, whose words nobody here can tell", sentence("Je to pro vás, a je to dobré."), "cs", "cs"],
  ["the picked voice's Cantonese, written with Chinese signs", sentence("你好，我喺電話入面。"), "yue", "yue"],
  ["the picked voice's Czech after a reply in English", sentence("Zítra máš dvě schůzky.", { before: TWO_ENGLISH }), "cs", "cs"],
  ["Vietnamese for a person whose own language the voice cannot speak", sentence("Ngày mai bạn có hai cuộc họp và một cuộc gọi.", { likely: ["nb-NO", "en"] }), undefined, "vi"],
  ["English through a Czech voice", sentence("This is the list you asked for."), "cs", "en"],
  ["the language of the picked voice", sentence("Okay."), "es", "es"],
  ["what the person usually speaks", sentence("Okay.", { likely: ["ja", "zh-CN", "en"] }), undefined, "zh-CN"],
  ["the language of the call, whatever the text looks like", sentence("Das ist nicht für eine Person.", { language: "es-MX" }), "en", "es-MX"],
  ["English, when the voice knows none of them", sentence("Okay.", { likely: ["ja"] }), undefined, "en"],
])("speaks in %s", (_why, asked, ofTheVoice, spoken) => {
  expect(languageToSpeak(asked, KNOWN, ofTheVoice)).toBe(spoken);
});
