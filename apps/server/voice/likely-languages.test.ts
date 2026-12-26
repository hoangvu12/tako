import { describe, expect, it } from "vite-plus/test";

import { likelyLanguages } from "./likely-languages.ts";

const wrote = (text: string, more: object = {}) => ({ role: "user" as const, kind: "text" as const, text, ...more });
const written = (...texts: string[]) => likelyLanguages(texts.map((text) => wrote(text)), []);

describe("the languages a person probably speaks", () => {
  it.each([
    ["en", "can you check what the weather is"], ["vi", "bạn kiểm tra giúp mình nhé"], ["es", "hola, ¿qué tal? los archivos están muy bien"], ["fr", "bonjour, je veux une copie avec vous"],
    ["de", "kannst du das bitte prüfen und mir sagen"], ["pt", "você pode fazer isso, obrigado"], ["it", "ciao, puoi controllare questo?"], ["nl", "kun je het voor mij doen"], ["id", "saya tidak bisa membuka ini"],
    ["pl", "proszę, sprawdź czy to jest dobre"], ["tr", "bana bir liste yap lütfen"], ["ru", "проверь, что это такое"], ["ja", "天気を調べてください"], ["zh-CN", "请帮我检查一下天气"], ["ko", "날씨를 확인해 주세요"], ["ar", "هل هذا على ما يرام"], ["hi", "कृपया मौसम देखें"], ["th", "ช่วยตรวจสอบอากาศ"],
  ])("finds %s in what they wrote", (language, text) => {
    expect(written(text)).toEqual([language]);
  });

  it("puts what they write most first, then the app's and the computer's language, each once", () => {
    const chat = [wrote("please check the release"), wrote("bạn xem lại giúp mình nhé"), wrote("cảm ơn bạn nhiều")];
    expect(likelyLanguages(chat, ["en", undefined, "de-AT"])).toEqual(["vi", "en", "de-AT"]);
  });

  it("goes by nothing the bot wrote, nothing heard on an earlier call and no single foreign word", () => {
    const chat = [wrote("Kannst du das bitte prüfen?", { role: "bot" }), wrote("હેલો હેલો હેલો", { via: "call" }), wrote("merci")];
    expect(likelyLanguages(chat, ["en"])).toEqual(["en"]);
  });
});
