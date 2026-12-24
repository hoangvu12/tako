const WORDS = {
  en: { one: "{names} is using this PC", more: "{names} are using this PC", stop: "Stop" },
  de: { one: "{names} benutzt diesen PC", more: "{names} benutzen diesen PC", stop: "Stopp" },
  es: { one: "{names} está usando este equipo", more: "{names} están usando este equipo", stop: "Detener" },
  fr: { one: "{names} utilise cet ordinateur", more: "{names} utilisent cet ordinateur", stop: "Arrêter" },
  hi: { one: "{names} इस कंप्यूटर का इस्तेमाल कर रहा है", more: "{names} इस कंप्यूटर का इस्तेमाल कर रहे हैं", stop: "रोकें" },
  it: { one: "{names} sta usando questo computer", more: "{names} stanno usando questo computer", stop: "Interrompi" },
  ja: { one: "{names} がこのコンピューターを使っています", more: "{names} がこのコンピューターを使っています", stop: "停止" },
  ko: { one: "{names}이(가) 이 컴퓨터를 사용 중이에요", more: "{names}이(가) 이 컴퓨터를 사용 중이에요", stop: "중지" },
  pl: { one: "{names} używa tego komputera", more: "{names} używają tego komputera", stop: "Zatrzymaj" },
  "pt-br": { one: "{names} está usando este computador", more: "{names} estão usando este computador", stop: "Parar" },
  ru: { one: "{names} использует этот компьютер", more: "{names} используют этот компьютер", stop: "Стоп" },
  tr: { one: "{names} bu bilgisayarı kullanıyor", more: "{names} bu bilgisayarı kullanıyor", stop: "Durdur" },
  uk: { one: "{names} користується цим комп'ютером", more: "{names} користуються цим комп'ютером", stop: "Стоп" },
  vi: { one: "{names} đang dùng máy tính này", more: "{names} đang dùng máy tính này", stop: "Dừng" },
  zh: { one: "{names} 正在使用这台电脑", more: "{names} 正在使用这台电脑", stop: "停止" },
  "zh-tw": { one: "{names} 正在使用這台電腦", more: "{names} 正在使用這台電腦", stop: "停止" },
};
const OTHER_TAGS = { pt: "pt-br", "zh-hant": "zh-tw", "zh-hk": "zh-tw", "zh-mo": "zh-tw" };

function known(tag) {
  const parts = tag.toLowerCase().split("-");
  for (; parts.length > 0; parts.pop()) {
    const code = OTHER_TAGS[parts.join("-")] ?? parts.join("-");
    if (WORDS[code]) return code;
  }
  return "en";
}

export function inUseWords(language, names) {
  const lang = known(language);
  const { one, more, stop } = WORDS[lang];
  return { lang, stop, text: (names.length === 1 ? one : more).replace("{names}", () => new Intl.ListFormat(lang).format(names)) };
}
