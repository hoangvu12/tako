# The tests in this folder

A test here stands for something a person does with Tako and would miss if it broke. It knows Tako only from outside: it
starts the server as a program, asks the addresses the page asks, listens on the live connection the page listens on, and
looks at the screen or at what a pretend service received. So it keeps passing when only the inside changes.

- `integration/<feature>.integration.test.ts`: our real server, no screen. At most 20 seconds a test.
- `whole-app/<feature>.e2e.test.ts`: the real page, the way a person uses it. At most 30 seconds a test.
- `map/map.ts`: one line for each test, with the sentences it shows to be true and the code it belongs to.
- `base/`: everything a test needs. Only the base may wait.

## A good example

`integration/reminders.integration.test.ts`. What makes it one:

- **It opens with its line of the map** (`mappedTest("T-F7", ["F4.1"], …)`), and each sentence of the line is a step. A red
  test says in which step it went red and which sentences are not shown to work.
- **It writes to a bot and reads the chat**, as a person does. What the bot does stands in the test, by the words it hears:
  `"Speak of the plumber": async () => "The plumber comes."`. The pretend AI refuses words nobody gave it an answer for, and
  the test goes red at once.
- **It waits for what happens** (`person.sees(bot, "The plumber comes.")`) and never for a time.
- **"Must not happen" gets something behind it.** The cancelled reminder was due before the tram's. When the tram's has
  come and the cancelled one has not, it never will.
- **Time is moved, not waited for** (`clock.goesOnTo(due)`). Everything due on the way happens, in order.
  A walk of half an hour costs a second, so put what is due minutes apart, and pass hours and nights with Tako off.
  Such a step shows what happens after the start, not that a server runs through the night, so its sentence says that Tako was off.
- **Tako is switched off like a computer** (`tako.isOffUntil(…)`) and starts again on the same data, at a later time.
- **The AI that checks a bot's steps is a pretend one too** and allows every step until a test says otherwise:
  `tako.checkingAi.fromNowOn("never answers")` in `integration/permissions.integration.test.ts`.
- **What a program of a bot could send goes through `tako.answersAProgram(…)`**, which has no sign-in. `person` is signed in.
- **Each test makes its own bots**, so the tests of a file share one server and don't see each other. A test that kills Tako
  (`integration/routines-killed.integration.test.ts`) gets a file, and so a server, of its own.

A test with a screen: `whole-app/routines.e2e.test.ts`. `person.opensTheApp()` opens a clean window, signed in with a
pairing code. The test finds things by what a person reads (`getByRole("button", { name: "Run now" })`), never by how the
page is built. A red test leaves a picture of its window; in the merge check it hangs on the run as `red-windows`.

## Writing one

1. Take the line for it into `map/map.ts`. A line without a test that runs is refused, and so is a test without a line.
2. Write the test and run it: `pnpm exec vp test run tests/integration/<feature>.integration.test.ts`.
3. See it red once, for the right reason. For a repair, on the version before it:
   `pnpm exec node scripts/testing/new-tests.mjs --before <commit> <test file>`. For something that already works, break that
   one thing on purpose, save it as a patch (`git diff > fault.patch`), take it back, and run the same with
   `--fault fault.patch`. The tool wants the red in a named step, not in the set-up. Then it runs the test five times.

The merge check does the last step with the version before by itself, for each new or changed test.

`TAKO_TEST_SERVER_COMMAND` replaces the command that starts the server, as a JSON list of the program and its words, so
the same tests can check another build of it.
