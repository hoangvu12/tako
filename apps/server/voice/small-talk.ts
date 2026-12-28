const PHRASES = new Set([
  "hello", "hi", "hey", "hiya", "yo", "hello there", "hi there", "hey there", "good morning", "good afternoon", "good evening", "good night",
  "how are you", "how are you doing", "how's it going", "what's up", "are you there", "you there", "can you hear me", "do you hear me",
  "thanks", "thank you", "thank you so much", "thank you very much", "thanks a lot", "many thanks", "bye", "goodbye", "bye bye", "see you",
  "chào", "xin chào", "alo", "a lô", "alô", "ê", "ơi", "khỏe không", "có khỏe không",
  "nghe không", "có nghe không", "nghe thấy không", "có nghe thấy không", "cảm ơn", "cám ơn", "cảm ơn nhiều", "cám ơn nhiều", "tạm biệt",
  "hola", "buenos días", "buenas tardes", "buenas noches", "gracias", "muchas gracias", "adiós", "olá", "oi", "bom dia", "boa tarde", "boa noite", "obrigado", "obrigada",
  "bonjour", "bonsoir", "salut", "allô", "allo", "merci", "merci beaucoup", "hallo", "guten tag", "guten morgen", "guten abend", "danke", "danke schön", "tschüss", "ciao", "buongiorno", "buonasera", "pronto", "grazie", "hoi", "bedankt",
  "привет", "здравствуйте", "алло", "алё", "спасибо", "cześć", "dziękuję", "merhaba", "teşekkürler", "halo", "terima kasih", "مرحبا", "السلام عليكم", "ألو", "شكرا",
  "こんにちは", "こんばんは", "おはよう", "おはようございます", "もしもし", "ありがとう", "ありがとうございます", "ハロー", "你好", "您好", "喂", "谢谢", "謝謝", "안녕", "안녕하세요", "여보세요", "감사합니다", "헬로",
  "नमस्ते", "हेलो", "हैलो", "हलो", "धन्यवाद", "હેલો", "હલો", "નમસ્તે", "হ্যালো", "ஹலோ", "హలో", "ಹಲೋ", "ഹലോ", "ਹੈਲੋ", "สวัสดี", "ฮัลโหล", "ขอบคุณ",
].map((phrase) => phrase.normalize("NFC")));
const FILLERS = ["um", "uh", "ah", "oh", "à", "ừm", "em", "anh", "chị", "bạn", "nhé", "nha", "ạ"];
const LONGEST_PHRASE = 4;

const spokenWords = (text: string): string[] =>
  text.normalize("NFC").toLowerCase().replace(/[\u2018\u2019]/g, "'").split(/[^\p{L}\p{M}\p{N}']+/u).filter(Boolean);

export function isSmallTalk(text: string, name: string): boolean {
  const ignored = new Set([...FILLERS, ...spokenWords(name)]), spoken = spokenWords(text), words = spoken.filter((word) => !ignored.has(word));
  for (let at = 0; at < words.length;) {
    const taken = Array.from({ length: LONGEST_PHRASE }, (_, shorter) => LONGEST_PHRASE - shorter)
      .find((count) => at + count <= words.length && PHRASES.has(words.slice(at, at + count).join(" ")));
    if (!taken) return false;
    at += taken;
  }
  return spoken.length > 0;
}
