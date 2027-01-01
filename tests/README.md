# The tests in this folder

A test here stands for something a person does with Tako and would miss if it broke. It knows Tako only from outside: it
starts the server as a program, asks the addresses the page asks, listens on the live connection the page listens on, and
looks at the screen or at what a pretend service received. So it keeps passing when only the inside changes.

- `integration/<feature>.integration.test.ts`: our real server, no screen. At most 20 seconds a test.
- `whole-app/<feature>.e2e.test.ts`: the real page, the way a person uses it. At most 30 seconds a test.
- `map/map.ts`: one line for each test, with the sentences it shows to be true and the code it belongs to.
- `base/`: everything a test needs. Only the base may wait.

## A whole test

```ts
const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-X1", ["X1.1"], async (step) => {
  const { person } = tako;
  const post = new PretendService("post", { send_mail: "changes" });
  await person.adds(post);
  const mia = await person.makesBot("Mia", {
    "Write to Ann": async (turn) => {
      await turn.uses("send_mail", { to: "ann@example.com", text: "Come on Friday" });
      return "Ann knows.";
    },
  });
  await step("A bot sends what it is asked to send", async () => {
    await person.writes(mia, "Write to Ann");
    await person.sees(mia, "Ann knows.");
    expect(post.got).toEqual([{ tool: "send_mail", input: { to: "ann@example.com", text: "Come on Friday" } }]);
  });
});
```

Three to copy from: `integration/reminders.integration.test.ts` (time, off and on), `integration/permissions.integration.test.ts`
(steps that must not run, cards) and `whole-app/routines.e2e.test.ts` (a window).

## How to

- **Name the line on the map.** `"T-X1"` and `"X1.1"` stand in `map/map.ts`. Each sentence of a case is one `step`, word for
  word. A red test says in which step it went red and which sentences are not shown to work. It also names each
  command of a bot that had no answer yet, and for how long: a hanging command, or only a slow machine. A line without a test is
  refused, and so is a test without a line.
- **Get a server.** `takoForThisFile({ permissionMode, startsAt })` starts one for the file, in an empty folder, and ends it.
  The tests of a file share it and run one after the other, so each makes its own bots. A test that kills Tako or cannot
  live with what another left gets a file of its own. A start costs one to three seconds.
  A second word, `takoForThisFile(settings, async ({ person }) => …)`, makes ready what has to stand there before the test begins.
- **Make a bot.** `person.makesBot(name, answers)`. The key is a piece of what the bot hears, the function is what it does:
  `turn.uses(tool, input)` calls one of its tools and gives back what the tool said, the returned text is its answer. When
  several keys fit, the one said last counts. When none fits, the pretend AI refuses and the test goes red at once. A last `"program"` gives the bot the pretend
  Claude program instead of the pretend web AI; each of its turns costs one dollar, and a turn of the web AI has no price. When a tool failed, let the answer say so ("I can't …", "It was blocked"),
  or Tako asks the bot again.
- **Let a bot write in pieces.** `turn.writes("The owl sleeps ")` sends a piece at once, and the returned text is the last one.
  Only in a thread that a bot started: there `page.showsBeingWritten(bot)` is what stands there so far, and the first 24
  characters come together. In its own chat a bot speaks with `send_message`, so an answer comes whole and written pieces stay
  hidden.
- **Wait until something is seen.** `person.sees(bot, text)`, `person.isAskedOnACard(bot)`, `post.getsOne()`, and in a window
  `shows(…)`. They end the moment it is there. Need another? Add it to the base with `until` of `live-connection.ts`, which
  looks again at each piece of news. Never wait for a time.
- **Show that something must not happen.** Make a second thing happen behind it and wait for that one: the cancelled reminder
  was due before the tram's, so when the tram's has come and the other has not, it never will.
- **Stop, start and kill.** `tako.isOffUntil(at)` stops Tako properly and starts it on the same data at that time.
  `tako.isSwitchedOffAndOn()` does the same at once, `tako.isKilledAndStartsAgain()` is a power cut. `tako.isKilledWhileItBringsTheBackupBack()`
  is one in the middle of a restore: 4,000 small files make the moving last, and a kill that missed the middle turns the test red. Each costs two to three
  seconds. To hit the middle of a bot's work, let the work stop there the first time (`new GetsStuck("the letter")`, in
  `integration/cut-work.integration.test.ts`), or let the service hold its answer (`post.holdsItsNextAnswer()`).
  A start after a kill uses saved compiled code, so no test shows the start that has to compile everything, which a person
  has once after an installation or an update.
- **Update from the last released version.** `takoForThisFile({ permissionMode, startsAs: lastReleaseForThisFile() })` starts the
  newest version on GitHub, which is downloaded once a file, and `tako.isUpdated()` starts today's on the same data.
  Until then the test talks to the released version, so use only what that version already has. Today's version has started once
  before the test begins, so its longer first start after an update is not shown.
- **Let Tako clean up by itself.** `takoForThisFile({ permissionMode, disk: "nearly full" })` tells it to keep more room free than any
  disk has. `await tako.cleansUpByItself()` puts files in that can go (`CAN_GO`) and files that have to stay (`HAS_TO_STAY`),
  starts Tako again and lets it look at the disk.
- **Let the server update itself.** `const releases = new PretendReleasePage()`, then
  `takoForThisFile({ permissionMode, installed: installedTakoForThisFile(releases) })` builds today's server as a release does (about
  eight seconds, before the test begins), installs it and runs it with `tako serve`. `releases.offers(version, { starts, signedBy })`
  puts a tiny pretend version on the page, signed with a key made for this test. Move the clock with `{ mayTakoRestart: true }`:
  an update restarts Tako in the middle of it. `await tako.isBackByItself()` waits until the old version runs again.
- **Install or update an AI program.** `const npm = pretendNpmForThisFile()`, then `takoForThisFile({ permissionMode, installsFrom: npm })`.
  `npm.offersClaude("2.1.355")` puts a version of the pretend Claude program there, which the real npm installs, and
  `npm.offersClaude("2.1.356", "half way, then the line breaks")` one whose download is cut. npm tries a download once instead
  of three times, because it waits ten seconds before the second.
- **Run the server package that npm installed.** `takoForThisTest({ permissionMode, installed: theInstalledPackage() })` inside the
  story, then `tako.startsInAnEmptyHome()` and `tako.pairsABrowserWithThePrintedCode()`. `TAKO_TEST_INSTALLED_TAKO` names the
  installed `tako` program. Where it is missing, as in every merge check, the test says that it was left out and why; `main.yml`
  installs the package and runs it after the merge. `tako.isSwitchedOff()` notes every program below the server and stops it, and
  `tako.leftRunning` is what of them still runs. A program that a bot put in the background, whose own command has ended, is no
  longer below the server and is not seen.
- **Give the person a finished voice.** `tako.getsAFinishedVoice({ name, recording, copy })` puts one in while Tako is off, with your
  words as its sound. No test makes one: that needs the real voice models. In every test the outside addresses that Tako can be given lead nowhere
  (`base/outside-addresses.ts`) until a pretend service takes one over; add a new one there.
- **Cut a page's connection.** `const page = await person.opensAPretendPage()` keeps the chats as the real page does, from
  the live connection alone. `page.isOffline()` cuts it, `await page.isOnline()` takes up what was missed and sends what was
  written meanwhile, `page.shows(bot)` is what the person would see, `page.knows(bot)` its name and
  whether it is unread. Two of them are two devices on one chat, the second from `(await tako.personOnAnotherDevice())`.
- **Damage the store of messages, or fill the disk.** `tako.isSwitchedOffAndOn(() => tako.store.isDamagedWhereItSays("the words"))`
  spoils the place on the disk where these words stand; `tako.store.whileTheDiskIsFull(async () => …)` refuses every new
  message meanwhile. It fills no real disk, so it says nothing about files other than the messages.
- **Repeat a red random mix.** `integration/random-mix.integration.test.ts` does random things in a random order, set by its
  starting number, and a red one says the number and everything it did. `TAKO_RANDOM_MIX=17 pnpm exec vp test run
  tests/integration/random-mix.integration.test.ts` repeats number 17. The order repeats exactly, the milliseconds do not,
  so run it a few times. At most 20 numbers in one run: `TAKO_RANDOM_MIX=1,2,3`.
- **Move the clock.** `clock.goesOnTo(at)`: all that is due on the way happens, in order. Half an hour costs a second, so put
  what is due minutes apart and pass hours and nights with Tako off. That shows what happens after the start, not that a
  server runs through the night, so the sentence says that Tako was off.
- **Open a window.** `const app = await person.opensTheApp()` in a test of `whole-app/`: a clean window, signed in. A second
  call is a second window. Find things by what a person reads (`app.getByRole("button", { name: "Run now" })`), never by how
  the page is built. A red test leaves a picture of its window; in the merge check it hangs on the run as `red-windows`.
- **Add a pretend outside service.** `new PretendService(name, { tool: "reads" | "changes" })`, then `person.adds(service)`.
  `service.got` is everything it received. With `"asks for a sign-in"` as the third word it lets nobody in before
  `person.signsInToTheToolServer(service)`, and after `service.hangsFromNowOn()` it takes every request and answers none. A service of another kind goes into `base/` the same way: a small server on this
  computer, on a free port, closed when the test ends.
- **Give a bot a website.** `takoForThisFile({ permissionMode, botsHaveABrowser: true })` gives the bots their own browser, a
  real Chrome. `new PretendWebsite("bank", { "/": () => "<form …>", "/letter": () => ({ goesTo: "/thanks" }) })` is a site
  whose pages stand in the test; a page gets the form that was sent and who is signed in (`signsIn: "Ada"` signs in). After
  `await bank.opens()` the bot works on it by the words on the page:
  `turn.uses("control", { steps: [{ do: "open", url: bank.address("/") }, { do: "type", name: "Words", text: "Hello" }, { do: "press", name: "Send" }] })`.
  `bank.got` is every form it received. `bank.address("/", "bank.evil")` is the same site under another name. The browser's
  first use costs about a second and a half, and the file two seconds more. Chrome is started once before the file's Tako
  starts, because its first start on a machine takes up to 17 seconds: no test shows how a bot copes with that first one.
  Give a page a title and something to press: on a bare one the bot's look takes a second longer. `person.sitesThatKnow(bot)`
  and `person.signsOutOf(site, bot)` are the list of sites in the bot's settings, and `person.letsBotsOpenThisNetwork(false)`
  shuts every pretend website for the bots.
  Each bot's Chrome stays open until the file ends, and a pile of them makes the last tests of a file two to three times as
  slow. A file with several such tests says `botsHaveABrowser: "one for all"`: its bots share one browser, as bots with the
  same browser profile do. That leaves out what a bot with a browser of its own would do. When one of its tests is red, the
  next ones can be red too, because the browser is still at work: read the first.
- **Let a bot buy.** `const shop = new PretendShop("shop", "$5.00")`, then `await shop.opens()`, is a shop with one cart. The
  bot opens it (`shop.isVisitedBy(turn)`), has the purchase confirmed (`shop.isConfirmedBy(turn)`, which also asks the person
  when the checking AI said no) and presses "Place order" (`shop.getsPressed(turn)`, which gives back what the press said).
  `shop.orders` counts what was paid, `shop.asks` is the total on the page from its next opening on.
- **Save a password or a key.** `person.savesLogin("bank.localhost", "ada", password, [mia])` saves a login for these bots,
  and the bot fills it in with `turn.uses("fill_login", {})`. When a bot has asked with `request_credential`,
  `person.typesTheSecretOnTheCard(mia, key)` answers and keeps the key in the Vault. When it asked for a login
  (`credential_id: "login"`), `person.typesTheLoginOnTheCard(mia, "ada", password, { remember: false })` answers without keeping it.
- **Save the key of an AI.** `const ai = await person.connectsTheirOwnAi(tako.webAi.address, key)` saves it in the settings, and
  `person.makesBot("Mia", answers, ai)` works with it. `tako.webAi.keysUsed` is the key of each request, oldest first.
- **Make a full backup and bring it back.** `const backup = await person.makesABackup(password)`, then `there.bringsBack(backup)`
  on this or another Tako and `await tako.isSwitchedOffAndOn()`, which finishes it. `person.opensABackup(backup)` only looks into it.
- **Send a picture.** `person.sendsAPicture(mia, bytes, "Look at my cat")`, and `person.pictureIn(mia)` is the first picture of the chat.
- **Send files.** `const note = await person.uploads("note.txt", "text/plain", bytes)`, then `note.line` goes into the words that
  are sent. `person.opensAFileOf(mia, message, note.path)` opens it from the chat, and `turn.knows` holds what the AI was given,
  pictures too. For the pretend Claude program that is all it heard in its session, as the real one remembers a session.
- **Point at a chat or a file, and forward a message.** `person.pointsAt(mia, "Look here", { chats: [nova], files: [path] })` is a message
  with an @; `person.findsAFileToPointAt(mia, "bring.txt")` is the path that the @ list offers for a file in the bot's folder.
  `person.forwards(nova, message, mia, "For you")` is Forward, with a note.
- **Show that a word stands nowhere.** `await tako.placesWith(password)` names each place that holds it: the server's log and
  its files, the live connection, what the pretend AI was given, and what the server answers about the chats, exports,
  notifications, settings and the Vault. Expect a harmless word in the same places first, so you see that it looks there.
  A notification comes a moment after the answer in the chat: `await person.isNotified(mia, "It is sunny.")` waits for it.
- **Look at what a bot remembers.** `const chat = await person.opensANewChatWith(mia)` is the same bot in an empty chat: write to it as
  to `mia`, and `turn.knows` there holds nothing of the old one. `person.whatItRemembers(mia)` is the page "What it remembers",
  with `review` for what waits for the person; `approvesTheFact` and `makesItForget` are its buttons.
- **Switch a skill.** `person.switchesTheSkill(mia, "family-letters", false)`, and `person.hasReadTheSkill` is "I've read it". `turn.knows`
  names the skills the bot was told of. The pretend Claude program looks for them in its folders, as the real one does.
- **Let a bot work in a project.** `takoForThisFile({ permissionMode, hasGit: true })` lets Tako find `git`, and nothing else of this
  machine; that git knows no settings and no sign-in. `const pond = tako.hasAProject("pond")` is a fresh repository in the test's own
  folder, with `pond.reads("readme.txt")` and `pond.git("status")`. A thread works in its folder only with the pretend Claude
  program: `new GitFolder(turn.worksIn).writes("fish.txt", "Nine fish")` is what the bot does there, and
  `(await person.threadOf(mia, "Fish")).folder` is that folder. `new PretendCodeHost("orchard")` is a place to fetch a repository from;
  `host.timesFetched` counts. Tako looks at the threads' own copies every quarter of an hour.
- **Let a bot leave a program running.** `takoForThisFile({ permissionMode, botsLeaveProgramsRunning: true })` lets Tako find `ps`, and ends
  whatever is left of its own processes when the file ends, also a red one. `const program = new ProgramLeftRunning()`, then the bot
  starts `await program.command()` with `background_job`: a program and a helper of it, which hold a line to the test as long as they
  run. `program.running` counts them now, `program.begun` all that ever began. They end by themselves when the test lets go of the line.
- **Give a bot its own account of an AI.** `const work = await tako.hasAClaudeAccount("work")`, then
  `person.makesBot("Ann", answers, work)`. In a bot's answer `turn.signedInAs` is the account it works with.
  `tako.claudeAccounts.signInRunsOutSoon("work")` lets the pretend Claude program renew that sign-in at its next start, with a
  key that works once, as the real one does.
- **Let a person connect an AI.** `tako.ai.doesNotKnowTheKey("wrong-key")` lets the pretend company refuse that one key.
  `await tako.hasAClaudeAccountNotSignedInYet("home")` is an account whose sign-in the test walks through, and
  `tako.claudeAccounts.codeFor("home")` is the code its page would show; any other code is refused.
- **Let an AI fail.** `throw new AiFails("The words of the company")` in a bot's answer. A routine's run asks the AI a second time before it
  counts as failed. `person.makesRoutineEvery(5, mia, name, prompt)` comes every five minutes, and `person.notificationsOf(mia)` is what
  the person was told.
- **Give a bot a backup AI.** `person.picksBackups(bot, { answers, ai })`. The first AI steps aside when its answer throws
  `new LimitReached()` or after `tako.claudeAccounts.losesItsSignIn("work")`. A backup for a Claude bot is
  `await person.connectsClaudeWithAPaidKey("Paid key")`: Tako never backs up with the same plan's other account, nor with an AI at a web
  address. `hasTheFreeAi: true` in `takoForThisFile` puts a pretend free AI program (`opencode`) where Tako looks for one.
- **Connect an app.** `const notes = new PretendApp("notes", { read_notes: "reads", add_note: "changes" })` beside
  `takoForThisFile({ permissionMode, offers: notes })`. `person.signsInTo(notes, "ada")` connects her account, and a bot uses it
  with `turn.uses("run_app_action", { app: "notes", action: "add_note", input: { text } })`. `notes.got` says which account did
  what. `notes.keyOf("bob")` is a key the app knows, `notes.endsTheSignInOf("ada", { mayRenew: false })` signs her out there,
  and after `notes.losesItsNextAnswer()` it does what it is asked and breaks the line before it answers.
  Every pretend app also has `custom_api_call` with `{ method, path }`, a call that the bot writes by hand.
  A tool that takes more than `text` names what it takes: `{ add_note: ["changes", "title", "readers[]"] }`, `[]` for a list.
- **Let something in an app start a routine.** `shop.hasNews("one jug")` is something new there. A bot listens with
  `turn.uses("create_trigger", { name, instructions, when: "app_event", event: { app: "shop", name: NEWS, says } })`, and Tako
  looks about once a minute, in a program of its own that the clock does not wait for:
  `await shop.isLookedInto(() => person.letsTheRoutineLook(name, clock))` goes on until it has looked, which it does only when
  nothing it found before still waits. `new PretendGmail()` is a pretend app with an inbox: `gmail.receives({ id, at, from, subject, text })`,
  and `gmail.written` is every draft and mail that a bot wrote. `person.makesRoutineForNewMail(...)` makes a routine that may only
  read and draft; its bot needs `"program"`, the pretend Claude program.
- **Connect a mailbox.** `const certificate = certificateForThisFile()`, `takoForThisFile({ permissionMode, trusts: certificate })`,
  then `await tako.connects(new PretendMailbox("ada@example.com", certificate))`. `mailbox.receives({ id, from, subject, text, file })`
  puts a letter in it, `mailbox.sent` is every letter that went out, and it can lose or hold its next answer. A bot uses it
  with `turn.uses("email_send_message", { account: "ada@example.com", to, subject, text })`. `person.isShownTheMail(bot)` waits
  for the mail's card and first says yes when Tako asks about the step itself; `saysYes` on that card is Send.
- **Choose what the AI that checks steps does.** It allows every step until `tako.checkingAi.fromNowOn("never answers")`.
  With `"goes by the rules and the person's words"` a rule covers a step that holds the words the rule has in quotes, and a
  mail or a purchase may go when each of its words, addresses and amounts stands in what the person wrote last. All else it
  stops. It names the "Ask first" rule when one covers the step, and leaves it to Tako to ask the person then.
  `person.addsRule("neverAsk", rule)` and `person.removesRule` change the two lists.
- **Answer a card.** `person.saysYes(bot, card)`, `saysNo`, `typesYes` (the typed "yes"), and `person.stops(bot)` is Stop. For a
  second device: `const otherDevice = await tako.personOnAnotherDevice()`, a person who does all of this too. It signs in as
  the phone app does; `"in the app's window"` signs in as the desktop's window does, `"for chats only"` as somebody who may
  only chat. `const live = await otherDevice.watchesLive()` is that device's own live view: `live.shows("Good morning")` waits,
  `live.everythingSeen` and `live.isOpen` say the rest. After `live.close()`, `live.open(tako.address, { ...otherDevice.signIn })`
  goes on where it was, as the page does after a lost connection. A second computer is a second `takoForThisFile` in the same file.
- **Link two computers.** `const network = new HomeNetwork()`, then `standsIn: network` in both `takoForThisFile`: they find each
  other through a pretend Tailscale and reach the same pretend AI. `desk.person.makesThisComputerHome()`, then
  `attic.person.seesHomeOnAnotherComputer()`, and they share settings and keys. `attic.isSwitchedOff()`, `attic.isSwitchedOn()`.
  They look for each other every few seconds: `attic.hearsFromItsOtherComputers()` moves its clock past that.
  After Home moves, `person.seesTheMainBotOn("this computer")` is true on the new one before the old one has let go, so wait for
  `"another computer"` on the old one too. `person.givesAnAiTo(mainBot, answers)` lets a bot that is already there answer.
  `voices: [voice]` in `takoForThisFile` is a voice that was made before the start.
  `desk.person.letsBotsUseTheOtherComputer("ask")` is the choice under that computer, and a bot works there after
  `turn.uses("select_computer", { computer })`. A computer's own screen cannot be tried here: no machine of the tests has one.
- **Rent a desktop.** `const service = new PretendRentedDesktops()`, `takoForThisFile({ permissionMode, hasSsh: true, reaches: [service] })`,
  then `person.rentsDesktops(service.key, bots)` and `person.usesTheDesktopOf(bot)`. `service.all` is every desktop it made, with what
  became of it. Nothing runs inside one: that the files in it are still there is the service's word.
- **Open the person's own Chrome.** `const browser = new PersonsBrowser()`, `takoForThisFile({ permissionMode, botsHaveABrowser: true, personsBrowser: browser })`,
  then `browser.shows(url)` and `await browser.getsTheExtension()`. It is a real Chrome with Tako's extension; only the desktop app around
  the server is pretended. `browser.tabsHeldByBots()` are the tabs a bot has in its hands.
- **Link a phone.** `const phones = new PretendPhones()`, `takoForThisFile({ permissionMode, phones })`, then
  `const phone = await tako.linksAPhone(phones)`. `phone.rang` is every alert it got, opened with its own key, `phone.shows` is what still
  stands on it, and `phones.everythingSent` is what Google's service saw. Tako waits a few seconds before it rings a phone, so let the
  clock go on. `person.reads(bot)` opens a chat, which takes its alerts away; `person.silences(bot)` switches a bot's alerts off.
  `person.removesThePhone(phone)` is Remove in the settings.
- **Talk on Telegram or Discord.** `const telegram = new PretendTelegram(7000001)`, `takoForThisFile({ permissionMode, reaches: [telegram] })`,
  then `person.talksOnTelegram(bot, telegram, ada)` connects one bot until the end of the test. `telegram.writes(ada, text)`,
  `telegram.shows(ada, text)`, `telegram.presses(ada, "Allow", "")`; a group is `takesTheBotInto` and `writesToTheBotIn`.
  `isCut()` and `isMended()` break its line. `PretendDiscord` does the same for one person, without groups.
- **Answer a question.** A bot asks with `turn.uses("ask_user", { questions: [{ question, options: [{ label }] }] })`:
  `person.answers(bot, card, "The late one")` picks, and `person.writesMeanwhile(bot, text)` writes while the bot still waits.
  `person.isAskedOnACard(bot, old)` waits for a card other than the old one.
- **Fill in a form.** A bot shows it with `turn.uses("show_ui", { components })`. `person.isShownAForm(bot, version)` gives the form
  with what it `holds`, then `person.fillsIn(bot, form, componentId, value)` and `person.presses(bot, form, componentId)`.
- **See whether a step asks.** `person.isAskedUntil(bot, hasHappened)` gives the card that is open, or nothing once the step has
  happened without one. A bot that has two tools of one name gets Tako's own with `agents_` in front: `agents_run_command`.
- **Let a check-in run.** `const mainBot = await person.turnsTheCheckInOn(answers)`, with one answer for `"the helper's part"` (it
  hands in with `check_in_hand_in`) and one for `"a report from your check-in"` (it writes with `check_in_message`). It comes at
  8:00, 13:00 and 17:00, so start the server just before and use `clock.goesOnTo`. The person must have written to some bot
  first, else the check-in only asks what they do. `checksIn(found, does)` in `base/check-in-offers.ts` is
  such a pair, and `offered-jobs.integration.test.ts` shows it whole. A bot has its browser in a check-in only when a "Never
  ask" rule stands in the settings, and uses it with the pretend Claude program: `person.turnsTheCheckInOn(answers, "program")`.
  Two check-ins in one test cost least from 12:00 to 13:00: `person.wantsCheckIns("every two hours")` before the first and
  `person.wantsCheckIns("three a day")` after it. Five hours of clock take over eight seconds.
  `tellsThem(text)` is such a pair for a check-in that only writes. `person.checkIn()` gives its looks, newest first, and what
  it cost this week; `person.wantsQuiet("12:30", "13:20")` sets quiet hours.
- **Knock at every address.** `letsIn(tako.address, headers, addresses)` from `base/addresses.ts` asks each one and gives what was
  not refused. The file lists the server's addresses under who may use them; a new address of the server gets its line there.
- **Ask as a program.** `person` is signed in. `tako.answersAProgram(…)` is not, like a program that a bot runs.
- **Cut the line between two computers.** `network.line.isCut()` breaks every connection between the computers of a
  `HomeNetwork`, `isMended()` lets new ones through. To break it in the middle of something, `stopsAfter(bytes)` holds the line
  after so many bytes, `await isInTheMiddle()` waits for that, and then `isCut()` or `goesOn()`. Something big has to go over the
  line, or it never gets there. Give a bot of the pretend Claude program work on the other computer only after
  `attic.person.looksAtTheModelsOf("claude")`, or that computer does not offer its model yet.
- **Move work to another computer.** `person.movesToTheOtherComputer(bot)` and `seesTheMoveOf(bot, "moved")`, or for a thread
  `movesTheThreadTo("computer-2", thread)` and `seesTheThreadHave("moved", thread)`. `botsThatLiveHere()` says who is where.
- **Press Stop as a window does.** `person.stops(bot)` stops whatever runs. A pretend page knows which turn it shows and what
  was written so far: `page.pressesStop(bot)`, and `page.pressesStop(bot, page.turnOf(bot))` for a press that comes late.
  `person.stopsTheCommand(bot, label)` ends one command alone.
- **Call a bot.** `const service = new PretendVoiceService()`, `takoForThisFile({ permissionMode, voiceService: service })`, then
  `person.choosesTheVoiceService("deepgram", key)` and `const call = await person.calls(bot)`. `service.linesOpen` counts the lines
  that cost money. `await service.hears(words, job)` is the person speaking and the voice giving the bot a job,
  `service.isAskedToSay(words)` is what Tako wants said, and `call.shows("bot", words)` is what the page of the call shows.
  Within a moment after the voice has spoken Tako takes what it hears for an echo: `await service.hasFallenSilent()` first. Give a
  bot that is called an answer for the last message that Tako asks for after a call. A red test leaves its call open and the
  next ones are then refused: read the first.
- **Let messages wait.** `page.sends(bot, text, sendId, "queue")` puts a line in the queue, `person.seesWaiting(bot)` reads the queue
  and `person.takesBack(bot, line)` deletes one.
- **Prepare before the test.** The second argument of `takoForThisFile` runs once before the tests of the file and does not count
  in their seconds. What the test is about (the restart, the update) stays in the test.
- **Give a bot a goal.** `person.setsAGoal(bot, text)`, and `await person.seesTheGoalEnd(bot, "completed")` gives its card.
- **Be a script.** `await tako.runsAScript("run", bot.name, words)` starts the `tako` command and gives its exit code and what it
  said. `send` without `--thread` writes into the newest chat of the bot.
- **Carry a team in a file.** `person.savesAsATeamFile(bots)` and `person.bringsInATeam(file)`.
- **Find the way back.** `person.searches(word)` and `person.opensTheChatAt(...)`; `person.needsYou()` is the list of what waits, and
  `person.findsInTheInbox(tab, words)` with `person.answersFromTheInbox(row, label)` is the inbox.
- **Read what was used.** `person.whatWasUsed("user", "The person")`. Counted by bot, Tako's own small jobs are in it too, and their
  number varies.
- **Say who the person is.** `person.isKnownAs(text)` fills in what every bot is told of them.
- **Use a web address of a bot.** `const door = await person.makesAWebAddress(bot, name, prompt)`, and `await door.takes(text)`
  says whether it was let in. A second argument is the number that a service gives each delivery.
  `person.givesAnotherKeyTo(name)` makes the address new.
- **Let the disk refuse one file.** `tako.whileItCannotSaveIts("bots", act)` lets only the list of bots fail to be saved, `"routines"` only
  the routines.
  `tako.spoilsItsFileOfLogins(words)` and `tako.losesItsFileOfSettings()` are for a Tako that is off.
- **Look whether words are really gone.** `tako.store.holds(words)` says whether any saved message still has them.
- **Switch fast mode.** `person.choosesTheSpeedOf(bot, "fast")` and `"normal"`; an answer of the pretend Claude program reads
  `turn.isInFastMode`. Number such answers, or a later step is satisfied by the words of an earlier one.
- **Use another AI program.** `PretendCodex`, `PretendPi`, `PretendMuseCode` and `PretendAcpProgram` (for every program that talks
  the Agent Client Protocol) answer like the others, with Tako's tools. `takoForThisFile({ permissionMode, engines: [codex] })`
  puts them where Tako finds them, `await person.looksAtTheModelsOf(codex.chosen.id)` lets Tako read what they offer, and
  `person.makesBot(name, answers, codex.chosen)` gives one to a bot. `await turn.mayRun(command)` is a step of the program's own
  that may need a yes, for Claude Code too. When a test is red, the last lines each program heard and said are in the report.

## See it red once

- **For a repair**, on the version before it:
  `pnpm exec node scripts/testing/new-tests.mjs --before <commit> <test file>`. The merge check does this by itself for each
  new or changed test.
- **For something that already works**, plant a fault: break that one thing in the app, `git diff > /tmp/fault.patch`, take it
  back, and run the same with `--fault /tmp/fault.patch`. One fault for each step. The patches are not committed.

The tool wants the red in the step you meant, not in the set-up. Then it runs the test five times as it is.

One test alone: `pnpm exec vp test run tests/integration/<feature>.integration.test.ts`. `TAKO_TEST_SERVER_COMMAND` replaces
the command that starts the server, as a JSON list of the program and its words, so the same tests can check another build.
