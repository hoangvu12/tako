import { describe, expect, it } from "vite-plus/test";
import { personOnly } from "./questions.ts";

describe("personOnly", () => {
  it("knows which of the person's own accounts, mailboxes or logins to use is theirs to say, in English and German", () => {
    for (const question of [
      // As a bot asked it on a real day, and a teammate answered it for the person.
      "Which email account should be connected — Gmail (person@example.test) or another provider?",
      "Which of your accounts should I send from?",
      "Which mailbox do you mean, the office one or the shop?",
      "Which login should I use for the supplier portal?",
      "Which Gmail or Outlook account should I send from?",
      "Welches E-Mail-Konto soll ich verbinden?",
      "Welches Postfach meinst du?",
      "Welchen Login soll ich für das Portal nehmen?",
    ]) expect(personOnly(question), question).toBe(true);
  });

  it("tells a sign-in from a log file or a signature", () => {
    for (const question of ["Should I sign into the shop first?", "Can you log in to the portal?", "Are you signed in?", "Do you want to sign-on with Google?", "Which of your sign-ins should I use?", "Which log-ins may I use?"]) expect(personOnly(question), question).toBe(true);
    for (const question of ["Should the log include timestamps?", "What log interval do you want?", "Which signing algorithm should the export use?"]) expect(personOnly(question), question).toBe(false);
  });

  it("leaves to a bot what it can decide", () => {
    for (const question of ["CSV or Excel?", "Which region should I deploy to?", "Which format should the report use?", "Welche Formulierung?",
      "Which section of the account statement should I summarise first?", "Welchen Teil des Kontoauszugs soll ich zusammenfassen?"]) expect(personOnly(question), question).toBe(false);
  });
});
