import { isMentionBoundary, isMentionNameContinuation } from "../../packages/shared/mention-boundary.ts";

// Beyond English: the words of the app's own Stop buttons in its language packs ("chat.stop", "vm.safety.stop").
const STOP_COMMANDS = new Set(["stop", "halt", "cancel", "abort", "stopp", "stoppen", "detener", "arrêter", "रोकें", "interrompi", "ferma", "停止",
  "중지", "멈추기", "zatrzymaj", "parar", "стоп", "остановить", "durdur", "зупинити", "dừng",
  "enough", "nevermind", "quit", "stahp", "basta", "detente", "déjalo", "dejalo", "pare", "chega", "arrête", "arrete", "arrête-toi", "stoppe", "aufhören",
  "fermati", "ruko", "dur", "그만", "멈춰", "やめて", "停"]);
// Everyday words elsewhere ("para mañana", "bas ek aur"), so a stop only when they are the whole line.
const WHOLE_LINE_STOPS = new Set(["para", "bas", "alto", "别"]);
const STOP_PHRASES = ["never mind", "forget about it", "forget it", "leave it", "kill it", "end it", "hör auf", "band karo", "bas karo"]
  .map((phrase) => new RegExp(`(?<![\\p{L}\\p{N}])${phrase}(?![\\p{L}\\p{N}])`, "gu"));
const STOP_FILLERS = new Set(["now", "please", "right", "immediately", "asap", "it", "that", "this", "everything", "all", "alles", "bitte", "sofort", "jetzt",
  "ok", "okay", "wait", "just", "hey", "pls", "plz", "the", "task", "job", "work", "working", "doing", "what", "you", "re", "s",
  "already", "seriously", "dude", "bro", "guys",
  "todo", "ahora", "ya", "tout", "maintenant", "tutto", "così", "ora", "subito", "tudo", "agora", "wszystko", "teraz", "всё", "все", "сейчас", "пожалуйста", "зараз",
  "hepsini", "şimdi", "lütfen"]);
function maskQuotedAndCode(value: string): string {
  const mentionsOnly = (span: string): string => (span.match(/@[\p{L}\p{N}._-]+/gu) ?? []).join(" ") || "quoted";
  const kept: string[] = [];
  let fence = "";
  for (const line of value.split("\n")) {
    if (fence) {
      const closing = line.trim().startsWith(fence);
      kept.push(closing ? "" : mentionsOnly(line));
      if (closing) fence = "";
      continue;
    }
    const opened = /^\s*(`{3,}|~{3,})/.exec(line);
    if (opened) {
      fence = opened[1]!;
      continue;
    }
    if (/^\s*>/.test(line)) {
      kept.push(mentionsOnly(line));
      continue;
    }
    // Typographic quotes too: smart-quote substitution rewrites straight ones.
    kept.push(line.replace(/`[^`\n]*`/g, mentionsOnly).replace(/["“”][^"“”\n]*["“”]/g, mentionsOnly));
  }
  return kept.join("\n");
}

export function addressesEveryone(text: string): boolean {
  const surface = maskQuotedAndCode(text);
  for (const word of ["everyone", "all"]) {
    for (let at = surface.indexOf("@"); at !== -1; at = surface.indexOf("@", at + 1)) {
      const candidate = surface.slice(at + 1, at + 1 + word.length);
      if (
        isMentionBoundary(surface, at) &&
        candidate.toLocaleLowerCase() === word &&
        !isMentionNameContinuation(surface.slice(at + 1 + word.length))
      ) return true;
    }
  }
  return false;
}

/** `ownName`: the bot it was sent to, which may be tagged. A tag of anyone else is a message about them, not a stop. */
export function isStopCommand(text: string, ownName?: string): boolean {
  const line = maskQuotedAndCode(text).normalize("NFC").toLowerCase();
  const untagged = ["everyone", ...(ownName ? [ownName.normalize("NFC").toLowerCase()] : [])].reduce((rest, name) => rest.split(`@${name}`).join(" "), line);
  const bare = untagged.match(/[\p{L}\p{M}\p{N}_-]+/gu) ?? [];
  if (bare.length && (bare.every((word) => WHOLE_LINE_STOPS.has(word)) || (bare.length >= 3 && bare.every((word) => word === "no")))) return true;
  const words = STOP_PHRASES.reduce((rest, phrase) => rest.replace(phrase, " stop "), untagged).match(/[\p{L}\p{M}\p{N}_-]+/gu) ?? [];
  return words.some((word) => STOP_COMMANDS.has(word)) && words.every((word) => STOP_COMMANDS.has(word) || STOP_FILLERS.has(word));
}
