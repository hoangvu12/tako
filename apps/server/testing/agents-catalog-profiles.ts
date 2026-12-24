const flag = (on: boolean) => (on ? "1" : "0");

/** Every combination agentsIntegration() can produce; a name without "+non-chief" is a Chief of Staff's conversation, and
 * every one is a direct chat whose bot may pick its computer, unless it says otherwise. */
export function agentsCatalogProfiles(): Record<string, Record<string, string>> {
  const all: Record<string, Record<string, string>> = {};
  for (const chief of [true, false]) {
    for (const skills of [false, true]) {
      for (const voice of [false, true]) {
        const name = [skills && "skills", voice && "voice", !chief && "non-chief"]
          .filter(Boolean).join("+") || "default";
        all[name] = {
          DUSK_SKILL_AUTHORING_ENABLED: flag(skills),
          DUSK_VOICE_NOTES: flag(voice),
          DUSK_CHIEF_OF_STAFF: flag(chief),
          DUSK_COMPUTER_SELECTION: "1",
        };
      }
    }
  }
  all["skills+voice+x"] = { ...all["skills+voice"]!, DUSK_X_RESEARCH: "1", DUSK_RESEARCH: "1" };
  all["skills+voice+x+team"] = { ...all["skills+voice+x"]!, DUSK_TEAM_PEOPLE: "1" };
  all["default+legacy-switches"] = { ...all.default!, DUSK_OWN_THREAD_CREATION: "1", DUSK_EXTERNAL_RUNTIME: "1", DUSK_ACTIVE_WAITS: "0" };
  for (const name of ["default", "skills+voice"]) all[`${name}+dusk`] = { ...all[name]!, DUSK_DEFAULT_BOT: "1" };
  all["default+no-computer-pick"] = { ...all.default!, DUSK_COMPUTER_SELECTION: "0" };
  all["default+opened"] = { ...all.default!, DUSK_OPENED_THREAD: "1" };
  return all;
}
