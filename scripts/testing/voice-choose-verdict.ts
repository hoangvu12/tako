export function whatWentWrong(report: Record<string, unknown>, narrow: boolean): string[] {
  const wrong: string[] = [...(report.errors as string[] ?? [])];
  const real = report.elevenLabsOnTheRealRoutes as Record<string, any> | undefined;
  if (real) {
    const OWN = ["Booking helper", "Front desk", "Order status"];
    const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
    const expect = (what: string, held: boolean) => { if (!held) wrong.push(`ElevenLabs on the real routes: ${what}`); };
    expect("saving the key made something in the account", same(real.keySaved.accountBefore, real.keySaved.accountAfter) && real.keySaved.saved.agent === null);
    expect(`own agents are not listed by name: ${real.keySaved.agentsListed}`, same(real.keySaved.agentsListed, ["Tako (made for you)", "Front desk", "Booking helper", "Order status"]));
    expect("“Tako (made for you)” did not make exactly one agent with tools of its own", same(real.takoMadeForYou.account.agents, [...OWN, "Tako"].sort()) && real.takoMadeForYou.account.tools > real.keySaved.accountBefore.tools && real.takoMadeForYou.saved.agent?.whose === "tako" && real.takoMadeForYou.saved.calls === "elevenlabs" && real.takoMadeForYou.calls.inUse);
    expect(`sentence 84 reads: ${real.cannotTakeCalls.calls.warns}`, real.cannotTakeCalls.calls.warns === "“Front desk” can't take calls yet: it is public and has no tool that hands a job to your bot.");
    expect("an agent that cannot take calls was saved all the same", real.cannotTakeCalls.saved.agent?.whose === "tako");
    expect("an own agent that can take calls was not put in use", real.ownAgent.saved.agent?.name === "Booking helper" && real.ownAgent.calls.inUse);
    expect("Remove did not ask first", Boolean(real.removeAsks.dialog) && same(real.removeAsks.accountWhileAsking, real.takoMadeForYou.account) && same(real.removeCancelled.account, real.takoMadeForYou.account));
    expect("Stop using left an agent in use or touched the account", real.stopUsing.saved.agent === null && !real.stopUsing.calls.inUse && same(real.stopUsing.account, real.takoMadeForYou.account));
    expect("Remove left Tako's agent or its tools in the account", same(real.removed.account, { agents: OWN, tools: 3 }));
  }
  const placesOf = report.callsRowPlaces as Record<string, Record<string, number[]>> | undefined;
  if (placesOf) {
    const saidOf = report.callsRowSays as Record<string, { warns: string | null; lines: number; button: string; removeButtons: number; inUse: boolean; takoRow: string }>;
    const gone = report.agentGoneAtTheService as Record<string, any>;
    const movesFrom = (first: string, state: string) => Object.entries(placesOf[first]).map(([what, was]) => ({ what, px: Math.max(...was.map((edge, at) => Math.abs((placesOf[state][what]?.[at] ?? NaN) - edge))) })).filter(({ px }) => !(px < 0.01));
    const moves: Record<string, unknown> = {};
    report.callsRowMoves = moves;
    for (const state of ["in use", "one reason", "two reasons", "Tako's agent gone", "Tako's agent made again"]) {
      moves[state] = movesFrom("key saved", state);
      for (const { what, px } of movesFrom("key saved", state)) wrong.push(`from key saved to ${state}, ${what} moved ${px} px`);
    }
    report.callsRowMovesWithMoreReasons = Object.fromEntries(["three", "four", "five"].map((count) => [count, { lines: saidOf[`${count} reasons`].lines, moved: movesFrom("key saved", `${count} reasons`) }]));
    for (const count of ["three", "four", "five"]) for (const { what, px } of movesFrom("key saved", `${count} reasons`)) wrong.push(`from key saved to ${count} reasons, ${what} moved ${px} px`);
    if (saidOf["two reasons"].warns !== "“Front desk” can't take calls yet: it is public and has no tool that hands a job to your bot.") wrong.push(`sentence 84 reads: ${saidOf["two reasons"].warns}`);
    const gonePage = saidOf["Tako's agent gone"], again = saidOf["Tako's agent made again"];
    if (gonePage.removeButtons || gonePage.button !== "Set up again" || gonePage.warns !== "The agent “Tako” is no longer in your ElevenLabs account.") wrong.push(`with Tako's agent deleted at ElevenLabs itself, its page shows ${JSON.stringify(gonePage)}`);
    if (gone.afterChoosingTako.agentsNamedTako !== 1 || !again.inUse || again.removeButtons !== 1) wrong.push(`choosing “Tako (made for you)” did not make the agent again: ${JSON.stringify({ ...gone.afterChoosingTako, ...again })}`);
  }
  const optionsPlaces = report.optionsPlaces as Record<string, Record<string, number[]>> | undefined;
  if (optionsPlaces) {
    const WORDS_ROW = "row: Words to know";
    const moved = (from: string, to: string, underTheWordsBox = false) => Object.entries(optionsPlaces[from]!).flatMap(([what, was]) => {
      const now = optionsPlaces[to]![what];
      if (!now) return [];
      if (underTheWordsBox && was[1]! > optionsPlaces[from]![WORDS_ROW]![1]!) return [];
      const edges = what.startsWith("select:") ? [1, 2, 3] : underTheWordsBox && what === WORDS_ROW ? [0, 1, 2] : [0, 1, 2, 3];
      const px = Math.max(...edges.map((edge) => Math.abs(now[edge]! - was[edge]!)));
      return px < 0.01 ? [] : [{ what, px }];
    });
    const pairs: Array<[string, string, boolean?]> = [
      ["deepgram, dictation not in use", "deepgram, as saved"], ["deepgram, as saved", "deepgram, answering list open"], ["deepgram, as saved", "deepgram, another model picked"],
      ["deepgram, as saved", "deepgram, saved model dropped"], ["deepgram, as saved", "deepgram, picked again"],
      ["voice page, no words", "voice page, Deepgram in use"], ["voice page, Deepgram in use", "voice page, words being filled in", true],
      ["voice page, Grok in use", "voice page, OpenAI in use"], ["voice page, Grok in use", "voice page, Deepgram in use, three services"],
      ...["the pause has no effect", "the words have no effect on calls", "the words have no effect on dictation", "the words have no effect on either", "calls with the voice on this computer", "calls and dictation on this computer"]
        .map((state): [string, string] => ["staged, every setting acts", `staged, ${state}`]),
      ["gemini, not in use", "gemini, in use"], ["gemini, in use", "gemini, list not read"], ["gemini, in use", "gemini, list read again"],
      ["elevenlabs, key saved", "elevenlabs, Tako's agent in use"], ["elevenlabs, Tako's agent in use", "elevenlabs, own agent in use"],
    ];
    const moves: Record<string, unknown> = {};
    report.optionsMoves = moves;
    for (const [from, to, underTheWordsBox] of pairs) {
      const compared = Object.keys(optionsPlaces[from]!).filter((what) => what in optionsPlaces[to]!).length;
      moves[`${from} -> ${to}`] = { compared, moved: moved(from, to, underTheWordsBox) };
      if (!narrow) for (const { what, px } of moved(from, to, underTheWordsBox)) wrong.push(`from "${from}" to "${to}", ${what} moved ${px} px`);
    }
  }
  const fresh = report["presets-fresh"] as { rows: Array<{ id: string; says: string }>; inUse: number } | undefined, used = report["presets-in-use"] as { rows: unknown[]; inUse: number } | undefined;
  if (fresh && (fresh.rows.length !== 6 || fresh.inUse !== 0 || !/\d MB/.test(fresh.rows.find((row) => row.id === "computer")?.says ?? ""))) wrong.push(`a fresh Voice page lists ${JSON.stringify(fresh)}`);
  if (used && (used.rows.length !== 8 || used.inUse !== 1)) wrong.push(`with two own presets and one in use the Voice page lists ${JSON.stringify(used)}`);
  if ("presetOpenedByKeyboard" in report && report.presetOpenedByKeyboard !== "deepgram") wrong.push(`Enter on the Deepgram row opened "${report.presetOpenedByKeyboard}"`);
  if ("presets-agent-gone" in report && JSON.stringify(report["presets-agent-gone"]) !== JSON.stringify(["The agent “Tako” is no longer in your ElevenLabs account."])) wrong.push(`with the ElevenLabs agent gone the preset rows warn ${JSON.stringify(report["presets-agent-gone"])}`); if ("presets-cannot-run" in report && JSON.stringify(report["presets-cannot-run"]) !== JSON.stringify({ says: "On this computerNot available for this kind of computer", opens: false })) wrong.push(`on a computer that cannot run the models the row reads ${JSON.stringify(report["presets-cannot-run"])}`);
  const realOne = report["presets-real-server"] as { rows: string[]; noneInUse: string | null } | undefined, realNone = report["presets-real-server-none-in-use"] as typeof realOne;
  if (realOne && (realOne.rows.length !== 8 || realOne.rows.filter((row) => row.includes("In use")).length !== 1 || !realOne.rows[6]!.includes("In use") || realOne.noneInUse !== null)) wrong.push(`with a preset of one's own in use the real server's list reads ${JSON.stringify(realOne)}`);
  if (realNone && (realNone.rows.length !== 6 || realNone.rows.some((row) => row.includes("In use")) || realNone.noneInUse !== "No preset is in use, so calls can't start.")) wrong.push(`with no preset in use the real server's list reads ${JSON.stringify(realNone)}`);
  const outside = report.outsideAddressesTried as string[];
  if (outside.length) wrong.push(`the server tried to reach ${outside.join(", ")}`);
  if (report.refusedKeyShows !== undefined && report.refusedKeyShows !== `${"•".repeat(19)}real`) wrong.push(`a refused key shows "${report.refusedKeyShows}"`);
  for (const [where, focus] of [["a service row", report.serviceRowFocus], ["a preset row", report.presetRowFocus], ["a service in first setup", report.setupRadioFocus]] as Array<[string, { what: string; seenAsKeyboardFocus: boolean; tint: string } | undefined]>) {
    if (focus && (!focus.seenAsKeyboardFocus || focus.tint === "none")) wrong.push(`${where} (${focus.what}) under keyboard focus shows no tint`);
  }
  const setupFocus = report.setupRadioFocus as { what: string } | undefined;
  if (setupFocus && setupFocus.what !== "gemini") wrong.push(`Down from the first service in first setup landed on "${setupFocus.what}"`);
  const arrows = report.arrowKeysAmongAgents as { what: string } | undefined;
  if (arrows && arrows.what !== "front-desk") wrong.push(`Down, Down, Up from the first agent landed on "${arrows.what}"`);
  const noSample = report.voiceWithNoSample as { row: string; playButtons: number; languagePill: string; voicePill: string } | undefined;
  if (noSample && (noSample.playButtons || /play/i.test(noSample.row) || !noSample.row.includes("'s voices."))) wrong.push(`a voice with no sample says "${noSample.row}"`);
  if (noSample && noSample.languagePill !== noSample.voicePill) wrong.push(`the bot's Language pill is ${noSample.languagePill}, the voice pill ${noSample.voicePill}`);
  for (const [name, seen] of Object.entries(report) as Array<[string, any]>) {
    if (seen?.list && (seen.list.height !== 362 || seen.button?.top !== 790)) wrong.push(`${name}: the list is ${seen.list.height} px high and the bottom button is at ${seen.button?.top}`);
    if (seen?.list && new Set(seen.rowButtons.map((button: { right: number }) => button.right)).size > 1) wrong.push(`${name}: the row buttons end at different places`);
    for (const part of [seen, seen?.setup]) {
      if (part?.searchBoxes) wrong.push(`${name}: a search box`);
      if (part?.grid && part.grid.scrollbar !== "none") wrong.push(`${name}: the voices show a scroll bar`);
    }
    if (seen?.slider && (seen.slider.bar.height !== 16 || seen.slider.knob.width !== 14 || seen.slider.knob.height !== 14)) wrong.push(`${name}: the slider's bar is ${seen.slider.bar.height} px and its knob ${seen.slider.knob.width} px`);
  }
  const cleared = report.cutShortCleared as { server: string; page: string } | undefined;
  if (cleared && (cleared.server !== "missing" || cleared.page !== "missing")) wrong.push(`clearing a download cut short left the server at "${cleared.server}" and the page at "${cleared.page}"`);
  const liesOver = report.voiceListLiesOver as { closed: string; open: string } | undefined;
  if (liesOver && liesOver.closed !== liesOver.open) wrong.push(`opening the bot's voice list moved the rows below it from ${liesOver.closed} to ${liesOver.open}`);
  const setupCleared = report.setupCutShortCleared as { server: string } | undefined;
  if (setupCleared && setupCleared.server !== "missing") wrong.push(`clearing a download cut short in first setup left the server at "${setupCleared.server}"`);
  return wrong;
}
