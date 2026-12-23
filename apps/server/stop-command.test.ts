import { describe, expect, it } from "vite-plus/test";

import { isStopCommand } from "./stop-command.ts";

describe("isStopCommand", () => {
  it("reads a message made only of stop words and fillers as a stop", () => {
    for (const text of ["stop", "Stop now!", "please stop", "STOP STOP", "cancel that", "abort", "halt it", "stop everything", "please stop the task now",
      "ok stop, that's enough", "STOP!!", "wait stop", "stop what you're doing", "just stop", "stop working", "cancel the task", "stop doing that"]) {
      expect(isStopCommand(text), text).toBe(true);
    }
  });

  it("reads a line that only says enough, never mind or forget it as a stop", () => {
    for (const text of ["that's enough", "ok enough", "enough!!", "Enough already", "nevermind", "never mind", "Never mind!", "forget it", "forget about it", "leave it",
      "quit", "kill it", "end it", "no no no", "No, no, no!", "stahp"]) {
      expect(isStopCommand(text), text).toBe(true);
    }
  });

  it("reads short everyday stops in other languages as a stop", () => {
    for (const text of ["basta", "¡Basta ya!", "para", "Para!", "detente", "déjalo", "pare", "chega", "arrête", "arrête-toi", "stoppe", "hör auf", "Hör auf bitte",
      "aufhören", "fermati", "basta così", "ruko", "bas", "bas karo", "band karo", "dur", "그만", "멈춰", "やめて", "停", "别", "alto"]) {
      expect(isStopCommand(text), text).toBe(true);
    }
  });

  it("reads the app's own word for Stop in each of its languages as a stop", () => {
    for (const text of ["stopp", "alles stoppen", "Bitte stoppen!", "STOPP", "detener", "detener todo", "arrêter", "arrêter tout", "रोकें", "interrompi", "ferma tutto", "停止",
      "중지", "멈추기", "zatrzymaj", "zatrzymaj wszystko", "parar", "parar agora", "стоп", "остановить всё", "durdur", "lütfen durdur", "зупинити", "dừng", "D\u1EEB\u006E\u0067", "Du\u031B\u0300ng"]) {
      expect(isStopCommand(text), text).toBe(true);
    }
  });

  it("reads a real sentence that merely has a stop word in it as a message, in every language", () => {
    for (const text of ["stoppen wir das Projekt?", "bitte nicht stoppen", "Stopp-Schild bestellen", "wann soll ich stoppen", "no detener", "detener el servidor", "arrêter de fumer", "ne pas arrêter",
      "रोकें नहीं", "non interrompi", "ferma il server", "停止服务", "不要停止", "停止してください", "중지 말고 계속", "nie zatrzymaj", "parar de compartilhar", "não parar", "не остановить", "стоп-лосс на 5%",
      "durdur ve yeniden başlat", "не зупинити", "dừng lại sau khi xong", "alles", "bitte", "todo", "`stopp`", "\"alles stoppen\"", "> alles stoppen"]) {
      expect(isStopCommand(text), text).toBe(false);
    }
  });

  it("takes @everyone and the bot's own name as a tag, and any other tag as a message about them", () => {
    expect(isStopCommand("@everyone stop")).toBe(true);
    expect(isStopCommand("@everyone alles stoppen")).toBe(true);
    expect(isStopCommand("@Chris Assistent stop", "Chris Assistent")).toBe(true);
    expect(isStopCommand("@Ben stop", "Ada")).toBe(false);
    expect(isStopCommand("@Adam stop", "Ada")).toBe(false);
    expect(isStopCommand("@everyone-else stop")).toBe(false);
  });

  it("reads any other message as a message, including a quoted or coded stop", () => {
    for (const text of ["", "all right", "stop using tabs", "don't stop", "pause", "stop the build and run tests", "`stop`", "\"stop\"", "> stop",
      "why did it stop?", "it stopped", "never stop", "non-stop", "stop-loss at 5%", "cancel my 3pm", "please stop the server and restart it", "stop\nthen deploy",
      "no don't stop", "wait", "ok", "cancel the meeting", "stop the music", "cancel the daily summary", "stop the reminder at 9", "don't forget the milk",
      "forget it, use the other file", "leave it on the desk", "kill it with fire tomorrow", "no", "para mañana", "bas ek aur", "alto contraste",
      "never mind the typo, ship it", "hör auf zu rauchen", "basta de tonterías, sigue", "enough of the intro, write the rest", "is that enough?", "don't"]) {
      expect(isStopCommand(text), text).toBe(false);
    }
  });
});
