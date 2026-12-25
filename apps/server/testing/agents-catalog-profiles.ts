const flag = (on: boolean) => (on ? "1" : "0");
const DIRECT_CHAT_THAT_PICKS_ITS_COMPUTER = { TAKO_COMPUTER_SELECTION: "1", TAKO_SCRIPTS: "1" };

export function agentsCatalogProfiles(): Record<string, Record<string, string>> {
  const all: Record<string, Record<string, string>> = {};
  for (const chief of [true, false]) {
    for (const skills of [false, true]) {
      for (const voice of [false, true]) {
        const name = [skills && "skills", voice && "voice", !chief && "non-chief"]
          .filter(Boolean).join("+") || "default";
        all[name] = {
          ...DIRECT_CHAT_THAT_PICKS_ITS_COMPUTER,
          TAKO_SKILL_AUTHORING_ENABLED: flag(skills),
          TAKO_VOICE_NOTES: flag(voice),
          TAKO_CHIEF_OF_STAFF: flag(chief),
        };
      }
    }
  }
  all["skills+voice+x"] = { ...all["skills+voice"]!, TAKO_X_RESEARCH: "1", TAKO_RESEARCH: "1" };
  all["skills+voice+x+team"] = { ...all["skills+voice+x"]!, TAKO_TEAM_PEOPLE: "1" };
  all["default+legacy-switches"] = { ...all.default!, TAKO_OWN_THREAD_CREATION: "1", TAKO_EXTERNAL_RUNTIME: "1", TAKO_ACTIVE_WAITS: "0" };
  for (const name of ["default", "skills+voice"]) all[`${name}+tako`] = { ...all[name]!, TAKO_DEFAULT_BOT: "1" };
  all["default+no-computer-pick"] = { ...all.default!, TAKO_COMPUTER_SELECTION: "0" };
  all["default+opened"] = { ...all.default!, TAKO_OPENED_THREAD: "1" };
  return all;
}
