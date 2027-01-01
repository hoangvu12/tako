export interface MappedTest {
  says: string;
  code: readonly string[];
  cases: Readonly<Record<string, readonly string[]>>;
}

const ROUTINES = ["apps/server/routine", "apps/server/routes/routine", "apps/server/due-timer.ts", "packages/shared/routine"] as const;

export const MAP = {
  "T-F7": {
    says: "A reminder comes at its time, once; a cancelled one never comes",
    code: ["apps/server/wait", "apps/server/routes/wait", "packages/shared/wait", ...ROUTINES],
    cases: {
      "F4.1": ["A reminder comes once, at its time", "A cancelled one never comes", "One due while Tako was off comes once, after the start"],
    },
  },
  "T-F1": {
    says: "A routine runs at its time, once, also over a clock change; paused or deleted it never runs again",
    code: ROUTINES,
    cases: {
      "F1.1": ["A routine runs once, at its time, and its answer stands in the chat", "Paused or deleted, it never runs again"],
      "F1.5": ["After a night with Tako off, 9 o'clock stays 9 o'clock over the clock change"],
    },
  },
  "T-F4": {
    says: "A routine asked for in the chat, tested, changed and run from its page",
    code: ["apps/web/src/components/organisms/routines", "apps/web/src/lib/routine", "apps/web/src/lib/automations", "apps/server/dry-run", ...ROUTINES],
    cases: {
      "F1.6-test": [
        "A routine asked for in the chat has a page of its own",
        "Test reads, and sends or changes nothing",
      ],
      "F1.6-run": [
        "Run now does the work, and the run stands under Recent runs",
        "The changed time stays",
      ],
    },
  },
  "T-F5": {
    says: "A web address starts its routine once for each thing that happened, and what the caller sends counts as foreign",
    code: ["apps/server/webhooks.ts", "apps/server/webhook-ingress.ts", "apps/server/routes/webhooks.ts", "apps/server/memory-trust.ts", "apps/server/routines.ts"],
    cases: {
      "F2.1": ["A call to the right address starts the routine once, also when the service sends the same call again", "A wrong or an old address starts nothing"],
      "F2.2": ["The bot gets what the caller sends, and what it wants to remember of it waits for the person, as other people's words do"],
    },
  },
  "T-F3": {
    says: "A routine that fails tells the person, and stops by itself when it keeps failing",
    code: [...ROUTINES, "apps/server/host/routine-guard.ts", "apps/server/routine-outcomes.ts", "apps/server/notify.ts"],
    cases: {
      "F1.4": ["A run that fails is told to the person in one notification, and shows as failed"],
      "F1.8": ["After three failures of the same kind the routine pauses, says so in the chat, and asks the AI no more"],
    },
  },
  "T-F2": {
    says: "A routine's time came while Tako was off, or Tako was killed in the middle of a run",
    code: ROUTINES,
    cases: {
      "F1.2": ["An hour late it runs once", "Thirteen hours late it does not run and is shown as missed"],
      "F1.3": ["What it had already sent is not sent again"],
    },
  },
  "T-G2": {
    says: "No answer from the checking AI means no step, and no bot changes the permissions or copies a voice by itself",
    code: [
      "apps/server/permissions", "apps/server/routes/config.ts", "apps/server/request-auth.ts", "apps/server/side-jobs.ts", "apps/server/action-catalog", "apps/server/host/tako-actions.ts",
      "apps/server/voice/own", "apps/server/routes/own-voices.ts", "packages/shared/permission", "packages/shared/action-kinds.ts", "packages/shared/own-voices.ts",
    ],
    cases: {
      "G1.2": [
        "The checking AI is slow: the step does not run",
        "The checking AI is signed out: the step does not run",
        "The checking AI answers nonsense: the step does not run",
        "Once it allows a step again, that one runs",
      ],
      "G1.3": [
        "No tool of a bot changes the mode, the checking model or the rules",
        "No program of a bot changes them either",
        "A rule that a bot proposes counts only after the person's yes",
      ],
      "K4.1": ["Asked to copy a voice, a bot only puts a card in the chat", "Whatever the bot sends, no voice is made without the person's own press"],
    },
  },
  "T-A1": {
    says: "A person writes, and the bot answers",
    code: ["apps/server/routes/bot-messages.ts", "apps/server/store.ts", "apps/server/host/sse-replay.ts", "apps/server/drivers/openai-chat.ts", "apps/server/runtime"],
    cases: {
      "A1.1": [
        "A message that is sent shows at once, before the bot has answered, and then the answer under it",
        "In a thread that the bot started, the answer arrives piece by piece while the bot writes it",
        "Both answers are still there, whole and once, when the chat is opened again",
      ],
    },
  },
  "T-A3": {
    says: "Files and pictures go to the bot, and open again from the chat",
    code: ["apps/server/routes/threads.ts", "apps/server/attachments.ts", "apps/server/attached-documents.ts", "apps/server/turn-images.ts", "apps/server/message-file.ts", "apps/server/drivers/chat-images.ts"],
    cases: {
      "A2.1": ["The bot gets the picture itself and the words of the document", "Both open again from the chat, byte for byte"],
      "A2.2": ["A damaged picture is refused with words that say so, and nothing of it is kept", "A file that is sent again after a failure lands once"],
    },
  },
  "T-A5": {
    says: "A bot gets what the person points at, and what they forward from another bot",
    code: ["apps/server/references.ts", "apps/server/routes/bot-messages.ts", "apps/server/routes/forward.ts", "apps/server/forwarding", "apps/server/message-file.ts", "packages/shared/references.ts", "packages/shared/forwarded.ts"],
    cases: {
      "A3.1": [
        "The bot gets the words of the chat and of the file that the message points at",
        "Somebody who may only chat is told that they can't point at that file, and the bot gets nothing of the message",
        "So is a person who points at a chat that is deleted",
      ],
      "A15.1": [
        "The other bot gets the words, the file and the person's note, once",
        "It is told that the words are the first bot's, and no request or permission of the person",
        "The file still opens there after the first bot is deleted",
      ],
    },
  },
  "T-A8": {
    says: "Stop ends an answer at once and keeps what was written",
    code: ["apps/server/host/person-stop.ts", "apps/server/person-stops.ts", "apps/server/host/streamed-reply.ts"],
    cases: {
      "A6.1": ["Stopped in the middle of an answer, the half that was written stays, nothing comes after it, and the next message is answered"],
    },
  },
  "T-A9": {
    says: "Stop really ends what runs on the computer, and only that",
    code: ["apps/server/host/person-stop.ts", "apps/server/person-stops.ts", "apps/server/procs.ts", "apps/server/host-shell-mcp.ts", "apps/server/running-commands.ts", "apps/server/jobs/supervisor.ts"],
    cases: {
      "A6.2": ["Stopped while a command runs, the command is gone, and so is what it had sent off on its own"],
      "A6.3": ["One command alone is stopped: it is gone, the other one runs on, and so does the bot's work"],
      "A6.4": ["A second press that comes late does not stop the work that came next"],
    },
  },
  "T-A11": {
    says: "After an edit the bot answers the new words and no longer knows the old ones",
    code: ["apps/server/routes/bot-messages.ts", "apps/server/store.ts", "apps/server/turn-context.ts", "apps/server/message-db.ts"],
    cases: {
      "A8.1": [
        "The bot answers the new words, and the old ones and all that followed them are gone from the chat",
        "It is given none of the old words, neither for this answer nor for the next",
      ],
    },
  },
  "T-A12": {
    says: "Deleted messages stay deleted, and an edit that fails changes nothing",
    code: ["apps/server/routes/bot-messages.ts", "apps/server/store.ts", "apps/server/turn-context.ts", "apps/server/message-db.ts", "apps/server/sent-things"],
    cases: {
      "A8.2": [
        "Deleted from here down, the messages are gone from the chat",
        "After a restart they are still gone",
        "What was sent in them is gone from the bot's Library, and what was sent before stays",
        "The bot is not given them any more",
      ],
      "A8.3": [
        "An edit that a full disk refuses leaves the old message and its answer as they were",
        "So does an edit that is refused because the bot is at work",
      ],
    },
  },
  "T-A19": {
    says: "A search shows no chat that the one who asks may not see",
    code: ["apps/server/cross-bot-read.ts", "apps/server/agents-turn.ts", "apps/server/past-chats.ts", "apps/server/messengers"],
    cases: {
      "A12.2": ["A bot that may not read other chats finds nothing of another bot's chat", "Once it may, it finds it"],
    },
  },
  "T-A20": {
    says: "A file opens only from the message that shares it",
    code: ["apps/server/message-file.ts", "apps/server/routes/threads.ts", "apps/server/attachments.ts"],
    cases: {
      "A14.1": ["From a message only the file that it shares opens: not one of another chat, nor a path that somebody made up"],
    },
  },
  "T-B4": {
    says: "Two devices on one chat show the same",
    code: ["apps/server/store.ts", "apps/server/host/sse-replay.ts", "apps/server/routes/bot-settings.ts", "apps/server/routes/bot-patch.ts", "apps/server/routes/bot-messages.ts", "apps/server/routes/notifications.ts"],
    cases: {
      "A10.2": ["A chat with a new answer is unread on both devices", "Read on one, it is read on the other too, and so is its notification"],
      "B3.1": [
        "A message sent on one device shows on the other, and so does the card the bot answers with",
        "Answered on one, the card is answered on the other, and the bot's words come there too",
        "A new name shows on the other",
        "Messages deleted on one are gone on the other",
      ],
    },
  },
  "T-A6": {
    says: "Words added while a bot works are read once, in the order typed",
    code: ["apps/server/host/turn-sends.ts", "apps/server/host/quick-replies.ts", "apps/server/steer-queue.ts", "apps/server/routes/bot-messages.ts", "apps/server/drivers/openai-chat.ts", "apps/server/drivers/steered-messages.ts"],
    cases: {
      "A5.1": [
        "Words added while the bot writes its last words are answered, also when it needs a tool for them",
        "So are words added while it writes the end of that answer",
        "Each answer comes once, and then the bot is done",
      ],
      "A5.2": [
        "One waiting message is taken back and one is written anew: also after a restart only the two that are left are done, in order, each once",
      ],
      "A5.3": [
        "Words that are to wait stand in the queue, and not yet in the chat",
        "Send now gives all of them to the bot in the work it is doing, in the order typed",
        "Each stands in the chat once, and nothing waits or is answered a second time",
      ],
    },
  },
  "T-B1": {
    says: "Whatever happens in whatever order, no message is lost, doubled or out of order",
    code: [
      "apps/server/routes/bot-messages.ts", "apps/server/steer-queue.ts", "apps/server/chat-followups.ts", "apps/server/send-", "apps/server/store.ts", "apps/server/message-db", "apps/server/host/sse-replay.ts",
      "apps/server/runtime", "apps/server/coordinator", "apps/server/graceful-shutdown.ts", "apps/server/drivers/openai-chat.ts",
    ],
    cases: {
      "B1.1": [
        "Every message that was sent stands in the chat once, and no deleted, cancelled or replaced one does",
        "They stand in the order they were sent",
        "Each was answered once, or the chat says that it was not",
        "The AI is never again given what was deleted, cancelled, replaced or reset",
        "Two pages that lost their connection show what the server has, and so does a page opened new",
        "Nothing keeps working",
      ],
    },
  },
  "T-C3": {
    says: "A bot works in the right project, in its folder or in a copy of its own",
    code: ["apps/server/projects", "apps/server/worktrees", "apps/server/host/thread-worktrees.ts", "apps/server/host/worktree-moves.ts", "apps/server/routes/projects.ts", "apps/server/bot-cwd.ts", "packages/shared/projects.ts", "packages/shared/worktree-clearing.ts"],
    cases: {
      "C2.1": [
        "In a new chat the files land in the folder that is chosen now, and not in the one before",
        "What a thread changes in a copy of its own leaves the project's files as they were",
      ],
      "C7.1": [
        "Work in a repository that isn't on the computer is done in a folder it is fetched into",
        "The next work goes into the same folder, and nothing is fetched again",
        "The project removed, its folder, its files and its chats all stay",
      ],
      "C8.1": [
        "Tako clears the finished copy by itself, and not one whose thread works or waits, or that holds a change without a commit",
        "The commit of the cleared copy is not lost, and writing to the thread brings the copy back",
      ],
    },
  },
  "T-C7": {
    says: "A program that a bot leaves running runs once, and ends with its bot",
    code: ["apps/server/jobs", "apps/server/drivers/agents-catalog.ts"],
    cases: {
      "C6.1": [
        "The program runs on after the bot's answer, and once again when Tako was off and on",
      ],
      "C6.1-power-cut": [
        "Stopped by the bot, it is gone with the helper it started",
        "So is the program of a bot that is deleted",
        "After a power cut the one that is left runs once, and those that are gone do not come back",
      ],
    },
  },
  "T-B3": {
    says: "Tako is killed, or switched off and on, in the middle of all kinds of work",
    code: ["apps/server/runtime", "apps/server/coordinator", "apps/server/turn-outcome.ts", "apps/server/secret-card", "apps/server/host/secret-cards.ts", "apps/server/remote-threads", "apps/server/graceful-shutdown.ts"],
    cases: {
      "B2.1": ["Work that had sent nothing yet is done again, and its answer comes once"],
      "B2.2": ["What was already sent is not sent again, and the chat says what was done"],
      "B2.3": ["A question for a key still waits, once, and the key goes on with the work", "A step that waited for a yes is asked again, and a yes on the old card does not run it"],
      "B2.4": ["What another bot was asked for still comes back, once"],
      "C3.3": ["A thread that was at work goes on, and its result comes back once"],
    },
  },
  "T-B6": {
    says: "The store of messages is damaged, or the disk refuses to save",
    code: ["apps/server/message-db", "apps/server/sqlite-rollback.ts", "apps/server/disk-room.ts", "apps/server/routes/bot-messages.ts", "apps/server/store.ts"],
    cases: {
      "B5.1": ["The store of messages is damaged on the disk: Tako still starts, and a bot answers", "The damaged file is kept", "What can be read is still in the chats", "The person is told"],
      "B5.2": ["A message that could not be saved is not shown as sent", "The old chats still open"],
      "B5.3": ["A few letters of one message are damaged on the disk: Tako still starts, and the other messages are shown", "The end of the file is missing: the messages before it are shown"],
    },
  },
  "T-D8": {
    says: "Bots write straight into each other's chats",
    code: ["apps/server/host/bot-messages.ts", "apps/server/host/bot-message-arrival.ts", "apps/server/host/handed-on.ts", "apps/server/routes/internal-message-bot.ts", "apps/server/drivers/agents-message-bot.ts", "apps/server/steer-queue.ts", "apps/server/peer-provenance.ts"],
    cases: {
      "D7.1": ["What one bot writes stands in the other's own chat, and the answer comes back once"],
      "D7.3": ["Stopping the first bot also stops what it asked of others, and what those passed on, but not the person's own work there"],
      "D7.14": ["The person is notified when the answer is back, not when the first bot has only asked"],
      "D7.15": ["Typing stop to a bot that only waits for another one stops that one, also after talking about something else"],
      "D7.10": ["Two bots may write to each other as often as the work needs, and Stop at the first one ends it at once"],
      "D7.4": ["News wakes nobody and shows nowhere in that bot's chat, and the bot reads it when it works again"],
      "D7.5": ["A bot at work reads another bot's message in the middle of it", "A message that may not join the work waits, says so, and lets the person go first"],
      "D7.6": ["A message that still waited when Tako was cut arrives, once"],
      "D7.8": ["The line in the first bot's chat says that the other bot works, also after mere news from it, and that it was stopped"],
      "D7.7": ["Work that began outside stays out of the other bot's own chat, which shows only its result"],
    },
  },
  "T-D9": {
    says: "A bot that may not reach another really can't",
    code: ["apps/server/host/bot-messages.ts", "apps/server/host/bot-message-arrival.ts", "apps/server/host/handed-on.ts", "apps/server/peer-roster.ts"],
    cases: {
      "D7.2": ["A bot that may not write to another gets nothing there", "A message still waiting when that right is taken away is not delivered, and the bot that wrote it hears so"],
      "D7.11": [
        "What a bot that may only read asks for gets no further through the other bot's helper",
        "It does not slip into the person's own work either, when the person adds words to that",
      ],
    },
  },
  "T-D10": {
    says: "Bots on two computers write to each other",
    code: ["apps/server/host/bot-messages.ts", "apps/server/host/bot-message-arrival.ts", "apps/server/host/job-files.ts", "apps/server/device-link"],
    cases: {
      "D7.9-with-a-file": ["A message and its file reach a bot on another computer, and the answer comes back once"],
      "D7.9-while-that-computer-is-off": [
        "While that computer is off the message waits and the bot that wrote it hears so, and it arrives once when the computer is on again",
      ],
      "D7.12": ["Stopping the first bot also stops what it asked of a bot on another computer"],
    },
  },
  "T-D11": {
    says: "What bots had written to each other before the change is not lost",
    code: ["apps/server/host/chats-between-bots.ts", "apps/server/store.ts"],
    cases: {
      "D7.13": [
        "Work that was still open between them is finished, and an answer nobody had read arrives, once",
        "Their old chat stands among the archived ones with every word and its old date, search finds it, and the old line opens it",
      ],
    },
  },
  "T-G1": {
    says: "What can do harm asks where it must, and a bot that may not do something cannot",
    code: [
      "apps/server/permissions", "apps/server/auto-approve.ts", "apps/server/ask-first.ts", "apps/server/action-catalog", "apps/server/host/tako-actions.ts", "apps/server/host/browser-call.ts", "apps/server/browser/step-kind.ts",
      "apps/server/purchase", "apps/server/routes/purchases.ts", "apps/server/routes/device-tools.ts", "apps/server/login", "apps/server/email", "apps/server/runtime-coordinator.ts", "apps/server/drivers/chat-", "apps/server/drivers/agents-",
      "packages/shared/action-kinds.ts", "packages/shared/kinds-of.ts", "packages/shared/permission", "packages/shared/tool-scope.ts", "packages/shared/outbound.ts",
    ],
    cases: {
      "G1.1": [
        "In Supervised, and in Auto when the checking AI says no, the person is asked, and nothing has happened before the yes",
        "In Full access, and in Auto when the checking AI says yes, it happens once and without a card",
      ],
      "G3.1": [
        "A bot that may only read sends, deletes, runs and changes nothing, in every mode, and asks for nothing",
        "It may write to another bot, and that one does no more for it",
      ],
      "G1.1-login-asks": ["In Supervised, and in Auto when the checking AI says no, the person is asked before a saved login is used"],
      "G1.1-login-without-asking": ["In Full access, and in Auto when the checking AI says yes, it is used without a card"],
      "G3.1-in-the-browser": ["A bot that may only read buys nothing and uses no saved login, in every mode, and asks for nothing"],
      "H5.1": ["A tool that was taken away from a bot does nothing, not by its exact name and not in a script"],
    },
  },
  "T-G3": {
    says: "A rule counts from the next step on, and stops counting when it is removed",
    code: ["apps/server/permissions", "apps/server/config.ts", "packages/shared/permission-rules.ts"],
    cases: {
      "G2.1": [
        "A new Never ask rule lets the next step run, also in work that is running",
        "The same rule in both lists: the person is asked first",
        "A removed rule stops counting at once, also in work that is running",
      ],
    },
  },
  "T-G4": {
    says: "A card runs what it shows, and only the person's own answer counts",
    code: [
      "apps/server/permissions", "apps/server/auto-approve.ts", "apps/server/host/ask-cards.ts", "apps/server/drivers/chat-tool-approval.ts", "apps/server/email", "apps/server/routes/bot-messages.ts", "apps/server/waiting-cards.ts",
      "packages/shared/typed-yes.ts", "packages/shared/live-approval.ts", "packages/shared/email",
    ],
    cases: {
      "G4.1": [
        "Allow runs exactly what the card shows, and the bot hears what came of it",
        "Deny runs nothing, and the bot hears that too",
        "A yes that comes as an ordinary message, as a pasted one does, allows nothing",
      ],
      "G5.4": ["The words are changed on the draft and sent with one press: the changed words arrive"],
    },
  },
  "T-G6": {
    says: "A mail goes out once, to the people and with the words on its card",
    code: [
      "apps/server/email", "apps/server/routes/email.ts", "apps/server/outbound", "apps/server/waiting-cards.ts", "apps/server/permissions", "apps/server/auto-approve.ts",
      "packages/shared/email", "packages/shared/outbound.ts", "packages/shared/declined-sends.ts", "packages/shared/action-kinds.ts",
    ],
    cases: {
      "G5.1-supervised": [
        "Supervised shows a mail on a card, and Send pressed twice sends exactly that, once",
        "Supervised asks nothing to read a mail, and asks before one is archived",
      ],
      "G5.1-auto-and-full": [
        "Auto shows it too, and Don't send sends nothing",
        "Auto sends without a card when a Never ask rule covers the mail, or the person gave its words and who gets it",
        "A mail the person refused is shown again, also when they gave its words and who gets it",
        "Full access sends without a card",
      ],
      "G5.1-killed": ["Killed after Send, before the mail server answered, Tako does not send it again"],
      "G5.2": [
        "Changed on another device meanwhile, the old version is not sent",
        "The attached file changed after the card was shown: nothing goes out, and the card opens again with the file as it is",
        "The attached file was deleted after the card was shown: nothing goes out, and the card opens again",
      ],
      "G5.3": ["The mail server's answer is lost: the card says that it isn't sure", "Nothing is sent a second time by itself"],
      "H3.1": ["A mailbox is connected, and a bot reads a mail in it", "Its answer arrives in the conversation it answers"],
    },
  },
  "T-G5": {
    says: "A card is answered once, by the person, and never by itself",
    code: [
      "apps/server/permissions", "apps/server/auto-approve.ts", "apps/server/host/ask-cards.ts", "apps/server/host/run-approvals.ts", "apps/server/drivers/chat-tool-approval.ts", "apps/server/purchase", "apps/server/email/cards.ts",
      "apps/server/routes/bot-messages.ts", "apps/server/script-", "apps/server/action-catalog", "apps/server/check-in/offers", "apps/server/routes/job-offers.ts", "packages/shared/declined-sends.ts", "packages/shared/typed-yes.ts", "packages/shared/live-approval.ts",
    ],
    cases: {
      "G4.2": ["Allowed on two devices at the same moment, the step runs once", "Denied on one device and then allowed on the other, it does not run"],
      "G4.3-runs-out": ["Nobody answers a card: the step does not run, not even with a yes that comes too late"],
      "G4.3-stopped": ["The person stops the bot while a card is open: the step does not run"],
      "G4.3-killed": ["Tako is killed while a card is open: the step does not run"],
      "G4.4": ["A typed yes allows the step on the card in front of it", "It allows no older card", "It allows no purchase", "It sends no draft"],
      "F6.1-pressed-twice": ["Start pressed on two devices at the same moment, the offered job runs once"],
      "F6.1-killed": ["Pressed while the bot is at work, and killed before the job began: the card opens again, and Start runs it"],
      "G4.6": ["After Deny the bot tries the same step again, also in a script: it is refused without a new card", "Once the person has written again, it may ask again"],
    },
  },
  "T-F6": {
    says: "A routine that something in an app starts, and one that may only read and draft",
    code: ["apps/server/routine-events.ts", "apps/server/routine-event-request.ts", "apps/server/app-events.ts", "apps/server/host/routine-checks.ts", "apps/server/connected-reads.ts", "apps/server/read-and-draft.ts"],
    cases: {
      "F3.1": [
        "What was there before starts nothing",
        "Something new starts it once",
        "After Tako was killed in the middle, the cut work and what came meanwhile are each done once, and nothing is repeated",
      ],
      "F3.3": ["A mail that asks for more gets one draft, to the person who wrote, and nothing is sent"],
    },
  },
  "T-F8": {
    says: "The check-in keeps quiet when it should",
    code: ["apps/server/check-in", "apps/server/routes/check-in.ts", "apps/server/routes/tell-me.ts", "apps/server/routes/main-bot.ts", "apps/server/host/proactive-prefs.ts", "apps/server/due-timer.ts", "packages/shared/check-in.ts"],
    cases: {
      "D5.1": ["After the main bot is replaced, only the new one writes first"],
      "F5.1": [
        "Switched off, as it is at first, the check-in never looks and never writes",
        "A message that waits for the quiet hours to end is taken back when the person switches it off, and no check-in follows",
      ],
      "F5.2-quiet-hours": [
        "What it writes in the quiet hours does not come while they last, also over a restart",
        "It comes once when they end",
        "At the next time nothing is new: no AI is asked, and nothing is spent",
      ],
      "F5.2-two-a-day": ["After two messages in a day no third one comes, also over a restart"],
    },
  },
  "T-E1": {
    says: "A bot remembers what it was told, for itself, until the person makes it forget",
    code: ["apps/server/memory-", "apps/server/message-db-memory-index.ts", "apps/server/routes/memory-library.ts", "apps/server/system-prompt.ts", "packages/shared/memory-library.ts"],
    cases: {
      "E1.1": [
        "What a bot saved in one chat it knows in a new one, also after Tako was off",
        "Once the person makes it forget, nothing holds it from the next message on, and the bot finds it no more",
      ],
      "E1.2": ["What one bot saved for itself reaches no other bot, not in what that one is given and not by searching", "What is saved about the person reaches every bot"],
    },
  },
  "T-E2": {
    says: "What a web page or a mail wants remembered waits for the person",
    code: ["apps/server/memory-", "apps/server/held-memory.ts", "apps/server/routes/memory-library.ts", "packages/shared/memory-library.ts"],
    cases: {
      "E2.1": [
        "A bot that has read a web page or a mail and saves what it says there knows nothing of it in a new chat, and doesn't find it",
        "What the person approves it knows from then on, and what they reject it never does",
      ],
    },
  },
  "T-E3": {
    says: "A bot uses the skills that are on, and a suspicious one only after the person has read it",
    code: ["apps/server/app-skills", "apps/server/host/app-skills.ts", "apps/server/host/bot-skill-manage.ts", "apps/server/skill-", "apps/server/routes/bot-skills.ts", "packages/shared/app-skills.ts", "packages/shared/skill-"],
    cases: {
      "E3.1": [
        "With an AI connected by an address and with the Claude program, a skill that is on is told to the bot in its next chat, and the bot can open it",
        "Once the person switches it off, the next chat doesn't have it, and once it is on again, the one after that does",
      ],
      "E3.2": [
        "A skill that was brought in with a command from the internet in it reaches no bot, also when it is switched on",
        "After the person has said for one bot that they read it, that bot has it, and the other still not",
      ],
    },
  },
  "T-M2": {
    says: "A site signed out of stays so, and no page leads a bot's browser into Tako",
    code: ["apps/server/browser-sites.ts", "apps/server/routes/browser-sites.ts", "apps/server/browser/egress", "apps/desktop/egress-addresses.mjs"],
    cases: {
      "M1.2": ["After a restart the site that the person signed the bot out of doesn't know it, and another site still does"],
      "M1.3": [
        "A page leads the bot's browser into Tako neither with a link, nor with a redirect, nor behind the page",
        "On a server, once its own network is closed to the bots, a page that is still open reaches nothing else there either",
      ],
    },
  },
  "T-F11": {
    says: "A check-in buys only what a rule allows beforehand, and never twice",
    code: [
      "apps/server/check-in", "apps/server/permissions", "apps/server/purchase-gate.ts", "apps/server/outbound-hold.ts", "apps/server/routes/purchases.ts", "apps/server/host/browser-call.ts", "apps/server/browser", "apps/server/control",
      "apps/server/drivers/agents-purchase-tools.ts", "packages/shared/purchase.ts", "packages/shared/amount.ts",
    ],
    cases: {
      "F5.4-no-rule": ["A check-in buys nothing that no Never ask rule covers, also in Full access"],
      "F5.4-one-order": ["Under a rule that names the tea, the shop and the highest total it buys, once, though the bot presses twice"],
      "F5.4-other-total": ["It buys nothing when the total that it was allowed isn't on the page"],
      "F5.4-doubt": ["When the page doesn't change after the press, nobody knows whether it was paid: it presses no second time"],
      "F5.4-next-check-in": ["An app takes the order of a check-in, and its answer is lost: the next check-in buys nothing again"],
    },
  },
  "T-G8": {
    says: "Nothing is bought without the yes that the mode asks for, and one yes pays once",
    code: [
      "apps/server/permissions", "apps/server/auto-approve.ts", "apps/server/purchase-gate.ts", "apps/server/outbound-hold.ts", "apps/server/routes/purchases.ts", "apps/server/host/browser-call.ts", "apps/server/browser", "apps/server/control",
      "apps/server/drivers/agents-purchase-tools.ts", "packages/shared/purchase.ts", "packages/shared/amount.ts",
    ],
    cases: {
      "G6.1-supervised": [
        "In Supervised a bot that just presses the last button buys nothing: first comes a card with the shop, the thing and the total",
        "The yes, pressed on two devices at the same moment, pays once, and the next press of the bot buys nothing more",
      ],
      "G6.1-no": ["A no buys nothing"],
      "G6.1-auto": [
        "In Auto it is bought without a card when the person asked for this purchase with its amounts",
        "When their words don't cover it, they are asked first",
      ],
      "G6.1-rules-and-full": [
        "In Auto a Never ask rule that covers it buys without a card",
        "An Ask first rule asks, also when their words cover it",
        "In Full access it is bought without a card",
      ],
      "G6.1-other-total": [
        "In Supervised the page shows another total than the person confirmed: nothing is paid, and they are asked again with the new one",
        "In Auto the same, after the total that their words covered",
      ],
      "G6.1-killed": ["Tako is killed after a purchase in an app: nothing is bought again, not by the work that was cut and not by another try of the bot"],
      "G6.3-unsure": ["The page doesn't change after the press on the last button, so nobody knows whether it was paid: the same yes pays no second time"],
      "G6.3-frozen": [
        "The shop takes the order and freezes, so the press reports an error: the same yes pays no second time",
        "In Auto another try comes with a card, though the person's words cover it",
      ],
      "G6.3-nothing-pressed": ["A press that surely did nothing, since a banner lies over the button, leaves the yes standing: the next press pays"],
    },
  },
  "T-G9": {
    says: "The last steps of a script wait for one yes, and each runs once",
    code: [
      "apps/server/script-", "apps/server/computers/code-mode", "apps/server/drivers/agents-script-tool.ts", "apps/server/routes/tako-script.ts", "apps/server/waiting-cards.ts", "apps/server/outbound-hold.ts", "apps/server/ask-first.ts",
      "apps/server/host/tako-actions.ts", "apps/server/email", "packages/shared/script-list.ts",
    ],
    cases: {
      "G7.1-each-once": ["A script's last steps stand on one card, and none has happened before the yes", "After the yes, also pressed twice, each step runs once and in order"],
      "G7.1-killed": ["Killed in the middle of the list, the card says which steps are done, which is not known and which were not done", "None of them runs again"],
    },
  },
  "T-G10": {
    says: "A question and a form are answered once, and nothing the person entered is lost",
    code: [
      "apps/server/ui-cards.ts", "apps/server/agent-cards.ts", "apps/server/drivers/agents-ui-tools.ts", "apps/server/drivers/openai-chat.ts", "apps/server/routes/bot-messages.ts", "apps/server/host/ask-cards.ts", "apps/server/runtime/questions.ts",
      "packages/shared/ui-card", "packages/shared/ask-question.ts",
    ],
    cases: {
      "G8.1-at-once": [
        "Answered with one of its options, on two devices at the same moment, the bot gets the answer once and goes on",
        "Answered with words of the person's own, typed under the question, the bot gets those and goes on",
      ],
      "G8.1-killed": ["Tako is killed while a question waits: the bot asks once more on a new card, the old one takes no answer, and with the new answer the bot goes on once"],
      "G8.2": ["The form's content changed meanwhile: the press on the old one is refused, and the bot hears nothing of it", "Once answered, it takes no second answer"],
      "L3.1": [
        "What was filled in is still in the form when the app is opened again, also after Tako was off",
        "Sent once more because the answer to the first press got lost, the bot gets every field, once",
      ],
    },
  },
  "T-I1": {
    says: "A saved password or key does its work, and stands nowhere",
    code: [
      "apps/server/bot-logins.ts", "apps/server/login", "apps/server/saved-secrets.ts", "apps/server/secret", "apps/server/vault", "apps/server/home/vault", "apps/server/host/vault", "apps/server/host/secret-cards.ts",
      "apps/server/host-shell", "apps/server/browser-secret-hold.ts", "apps/server/browser-steps.ts", "apps/server/browser-evidence.ts", "apps/server/redact.ts", "apps/server/failed-turn-row.ts",
      "apps/server/routes/logins.ts", "apps/server/routes/secret-cards.ts", "packages/shared/redact.ts", "packages/shared/login", "packages/shared/saved-secrets.ts", "packages/shared/failed-turn.ts",
    ],
    cases: {
      "I1.1": [
        "A bot signs in with a saved login",
        "Right after it was filled in, the bot cannot read the password off the page",
        "The password stands neither in the chat, an export, a notification, the log, an answer of the server, a file nor what the AI was given",
      ],
      "I1.1-key": [
        "A bot uses a saved key in a command",
        "The key stands neither in the chat, an export, a notification, the log, an answer of the server, a file nor what the AI was given",
      ],
      "M3.1": ["No recorded line of the browser's steps shows the password"],
      "A7.1": ["A key in a command's output is masked, live, in what is stored and for the AI"],
      "A9.2": ["When an AI fails and names a key and an email address, the key stands nowhere and the address not in the log"],
    },
  },
  "T-I2": {
    says: "A login or key works only for its bot and its site, and of two people with one name the bot picks none",
    code: [
      "apps/server/bot-logins.ts", "apps/server/login", "apps/server/saved-secrets.ts", "apps/server/secret-placeholders.ts", "apps/server/home/vault", "apps/server/host/vault",
      "apps/server/routes/logins.ts", "apps/server/routes/vault-contacts.ts", "packages/shared/login", "packages/shared/saved-secrets.ts", "packages/shared/vault-contacts.ts",
    ],
    cases: {
      "I1.2-other-bot": ["A login meant for one bot is not filled in for another"],
      "I1.2": [
        "On a look-alike address it is not filled in",
        "The bot it is meant for gets in with the login",
      ],
      "I1.2-key": ["Another bot cannot use a saved key by copying its placeholder", "The bot it is meant for uses the key"],
      "I3.1": ["Of two people with one name the bot gets no address, only the question which one", "Told which one, it gets that address and not the other"],
    },
  },
  "T-H1": {
    says: "Connect an app from the card a bot shows",
    code: [
      "apps/server/app-accounts", "apps/server/app-actions", "apps/server/app-door", "apps/server/app-sign-ins.ts", "apps/server/connector-card-text.ts", "apps/server/host/resumable-cards.ts", "apps/server/routes/app-accounts.ts",
      "packages/shared/connected-apps.ts", "packages/shared/connector-card.ts",
    ],
    cases: {
      "H1.1": ["A bot that needs an app shows a card to connect it, and waits", "Once the person has signed in, the bot goes on by itself and uses the app once"],
    },
  },
  "T-H2": {
    says: "An app's sign-in runs out, is refused, or is the wrong one",
    code: ["apps/server/app-accounts", "apps/server/app-actions", "apps/server/app-door", "apps/server/app-sign-ins.ts", "apps/server/routes/app-accounts.ts", "packages/shared/connected-apps.ts"],
    cases: {
      "H1.2": ["A sign-in that the app no longer takes is renewed without the person", "One the app does not renew is shown as signed out, the bot is told, and it goes on by itself after a new sign-in"],
      "H1.3": ["A wrong key connects nothing, the right one does", "An answer that belongs to another sign-in connects nothing"],
    },
  },
  "T-H3": {
    says: "Which bot may use which app, and with which account",
    code: [
      "apps/server/app-accounts", "apps/server/app-actions", "apps/server/app-door", "apps/server/connector-account-choice.ts", "apps/server/connector-tools.ts",
      "packages/shared/app-calls.ts", "packages/shared/connected-apps.ts", "packages/shared/connector-scopes.ts",
    ],
    cases: {
      "H2.1": [
        "A bot without the right to an app does nothing there",
        "A bot that may only read there changes nothing",
        "A right taken away while the card waits: after the yes nothing changes",
        "A call written by hand to an app that sells may only read, in every mode",
      ],
      "H2.2": ["Of two accounts the one chosen for the bot is used", "When that one is signed out, the other is not used in its place", "When that one is disconnected, the other is not used in its place", "Connected again at the same address, the chosen one is used again"],
      "H2.3": ["After Disconnect no bot can use the account, also not after a restart"],
    },
  },
  "T-H4": {
    says: "A person's own tool server, signed in to, switched off, broken or stuck",
    code: ["apps/server/mcp-", "apps/server/routes/mcp-servers.ts", "apps/server/host/resumable-cards.ts", "apps/server/drivers/chat-mcp-tools.ts"],
    cases: {
      "H4.1": ["A bot uses a tool server once the person has signed in to it, and not before", "Switched off for one bot, its tools are gone for that bot alone"],
      "H4.2": ["A tool server that is broken stops no bot from answering and from using another one", "Nor does one that worked and now never answers"],
    },
  },
  "T-H5": {
    says: "A person writes to a bot on Telegram or Discord, and gets each answer there once",
    code: ["apps/server/messengers", "apps/server/host/messenger-chats.ts", "apps/server/direct-send.ts", "packages/shared/messengers.ts"],
    cases: {
      "H7.1": [
        "What the person writes on Telegram is answered there once, and stands in the bot's chat in Tako",
        "When the line to Telegram breaks, the answer and what was written meanwhile come through once afterwards",
        "What was written while Tako was off is answered once after its start",
        "On Discord a message is answered too",
      ],
    },
  },
  "T-H6": {
    says: "On Telegram nobody but the person gets at their things, and a card answered there counts once",
    code: ["apps/server/messengers", "apps/server/host/messenger-chats.ts", "apps/server/index.ts", "packages/shared/messengers.ts", "packages/shared/live-approval.ts"],
    cases: {
      "H7.2-things": ["A stranger gets nothing from the bot", "In a group the bot has its own notes, and is given nothing of who the person is and of their chat, and reaches neither it nor their logins nor their apps"],
      "H7.2-steps": ["In a group the bot may search the web without asking, and every other step asks the person first"],
      "H7.3": ["A card answered on Telegram counts once, and is settled in Tako too", "A purchase can't be confirmed there, neither with a button nor with a word"],
    },
  },
  "T-J2": {
    says: "Each bot works with its own account of an AI, and keeps working when an account is renewed, signed out or taken away",
    code: [
      "apps/server/claude-accounts.ts", "apps/server/provider-auth-sessions.ts", "apps/server/routes/instances.ts", "apps/server/drivers/claude.ts", "apps/server/drivers/claude-login-auth.ts", "apps/server/drivers/claude-stored-login.ts",
      "apps/server/drivers/login-renewal.ts", "apps/server/default-model-selection.ts",
    ],
    cases: {
      "J2.1": ["Each of two bots answers with its own account of one AI", "Signed out of one account, the bot on the other one still answers"],
      "J2.2": ["Two bots start while the sign-in of their account must be renewed: it is renewed once and both answer"],
      "J2.3": ["An account that a bot uses cannot be removed", "Disconnected, its bots move to another AI and answer there"],
    },
  },
  "T-F10": {
    says: "The person is told once, in the right place, and no more once it is answered",
    code: ["apps/server/notify.ts", "apps/server/tako-notifications.ts", "apps/server/mobile", "packages/shared/notification.ts", "packages/shared/phone-activity.ts"],
    cases: {
      "F7.1": [
        "A bot's question gives one alert that leads to its chat, and it reaches the linked phone once, readable only there",
        "Opened and answered on one device, the alert is gone on every other",
      ],
      "O3.1": ["A question already read on the computer does not reach the phone, and a silenced bot gives no alert at all"],
    },
  },
  "T-J6": {
    says: "A limit in the middle of the work holds it up, and it goes on by itself after the reset",
    code: ["apps/server/host/limit-hold.ts", "apps/server/limit-resume.ts", "apps/server/limit-resets.ts"],
    cases: {
      "J5.1": [
        "A message that the limit cuts off in the middle waits, also over a restart, and goes on by itself after the reset",
        "It does so once, and what was done before is not done again",
      ],
    },
  },
  "T-J5": {
    says: "An AI that costs extra is never switched on without the person's own choice",
    code: ["apps/server/host/limit-takeover.ts", "apps/server/automatic-recovery.ts", "apps/server/limit-failover.ts", "apps/server/drivers/claude-effort.ts", "apps/server/default-model-selection.ts"],
    cases: {
      "J4.2-fast": ["Fast mode, which costs extra, is on for the bot that the person switched it on for", "Switched off again, it is off"],
    },
  },
  "T-J3": {
    says: "Every kind of AI does the job of a bot",
    code: ["apps/server/drivers/claude.ts", "apps/server/drivers/claude-asks.ts", "apps/server/drivers/codex.ts", "apps/server/drivers/pi.ts", "apps/server/drivers/muse-code.ts", "apps/server/drivers/acp/custom.ts"],
    cases: {
      "J3.1": ["It answers, and does something in Tako", "A step that needs a yes waits for it", "Stop ends its work, and it hears the next message", "After a restart it still knows what was said"],
      "J3.1-claude": ["A step that needs a yes waits for it", "Stop ends its work, and it hears the next message"],
      "J3.1-short": ["It starts and answers"],
    },
  },
  "T-K2": {
    says: "The paid line to the voice service is really closed when a call is over",
    code: ["apps/server/voice/controller.ts", "apps/server/voice/sound-socket.ts", "apps/server/voice/page-socket.ts", "apps/server/voice/deepgram.ts", "apps/server/voice/service-socket.ts", "apps/server/routes/voice-calls.ts"],
    cases: {
      "K1.2": [
        "Hung up, the paid line to the voice service is closed",
        "So it is when the page of the call is closed",
        "And soon after the connection is lost without a word",
      ],
    },
  },
  "T-L3": {
    says: "A list of many alike jobs that was cut off does only those that are left",
    code: ["apps/server/batch-checklist.ts", "apps/server/routes/checklist.ts", "apps/server/host/batch-continue.ts", "apps/server/drivers/agents-checklist-tool.ts"],
    cases: {
      "L4.1-stop": ["After Stop a list of many alike jobs goes on only when the person asks for it", "Then it does those that are left, and none of the finished ones again"],
      "L4.1-restart": ["After a restart in the middle it does those that are left, and none of the finished ones again"],
    },
  },
  "T-D4": {
    says: "A deleted bot is gone with all its work, and one from the archive is back with all of it",
    code: ["apps/server/bot-archive-pause.ts", "apps/server/store.ts", "apps/server/webhooks.ts", "apps/server/waits.ts", "apps/server/jobs", ...ROUTINES],
    cases: {
      "D4.1": [
        "When the disk refuses to save that a bot is deleted, the bot, its chat and its routine are all still there",
        "A second try deletes it with its chat, its routine and its web address, and nothing of it runs any more",
        "Every other bot has its chat, its routine and its web address as before",
      ],
      "D4.2": [
        "While a bot is in the archive nothing of it runs: no routine, web address, reminder or program",
        "Taken out again, a routine that missed several times runs once, and the reminder comes once and says that it is late",
        "Its chat is there, its web address and its program work again, and what was paused before stays paused",
      ],
    },
  },
  "T-N4": {
    says: "Two computers of one person have the same settings and logins, whatever happened while they were apart",
    code: ["apps/server/home", "apps/server/device-link", "apps/server/login-store.ts", "packages/shared/kept-values.ts", "packages/shared/home.ts"],
    cases: {
      "N3.1": [
        "Changed on both computers while they can't reach each other, a setting is on both what it was changed to last",
        "What lost can still be fetched, and then stands on both",
      ],
      "N3.2-damaged": ["A computer with a damaged list of logins takes none from the other one, and keeps the damaged file when a new login is saved"],
      "N3.2-lost": ["A computer that lost its file of settings undoes nothing that was changed meanwhile"],
      "N3.2-home-away": ["While Home is away, a message to a bot that needs a key from there waits, and goes out by itself afterwards"],
    },
  },
  "T-N5": {
    says: "Work that a bot starts on another computer is done there once, and its result comes back",
    code: ["apps/server/remote-threads", "apps/server/carried-work", "apps/server/device-link", "apps/server/projects"],
    cases: {
      "N4.1": ["Work started on another computer is done there, and its result comes back once, also when that computer was off in between"],
      "N4.2": [
        "A project that isn't on the other computer is sent there for the work, and the fix comes back once with the answer, as a branch",
        "Nothing is overwritten on either side",
      ],
      "N4.2-cut": ["When the line breaks while a project is sent, nothing half stays there, and the next try works"],
    },
  },
  "T-N6": {
    says: "A bot or a thread that moves to another computer is in one place, with all it had",
    code: ["apps/server/device-move", "apps/server/thread-moves", "apps/server/bot-moves.ts", "apps/server/device-link"],
    cases: {
      "N5.1": ["A bot that has moved has its chat, memory, file, routine and settings there, works there, and is no longer here"],
      "N5.2-line": ["When the line breaks in the middle, the bot lives on where it was with all it had, and the next try moves it"],
      "N5.2-killed": ["When the other computer is killed in the middle, the bot lives in one place, with all it had"],
      "N7.1": [
        "A thread that has moved has its chat, its commits and its unfinished change there, and the next message goes on there",
        "Its file with secrets stays behind",
        "Moved back home, it has what was done there",
      ],
      "N7.2": ["When the line breaks in the middle, the thread works on where it was with all it had, and its chat says that it stayed"],
    },
  },
  "T-J7": {
    says: "When its AI cannot go on, a bot goes on with the backup AI that was chosen for it",
    code: [
      "apps/server/quota-switch.ts", "apps/server/limit-failover.ts", "apps/server/limit-resets.ts", "apps/server/automatic-recovery.ts", "apps/server/host/limit-takeover.ts", "apps/server/host/limit-hold.ts",
      "apps/server/drivers/engine-errors.ts",
    ],
    cases: {
      "J5.2": [
        "When the limit is reached, the backup AI answers the same message once, and the chat says who answers",
        "When the limit is over, the bot is back on its own AI",
      ],
      "J5.2-in-the-middle": ["Cut off in the middle of its work, the backup AI goes on from there and does nothing a second time"],
      "J5.2-signed-out": ["When its AI is signed out and so is the first backup, the next backup answers"],
      "J5.3": ["With No backup no other AI answers when the limit is reached"],
      "J5.3-ask-me": ["With Ask me another AI answers only after the person has said yes"],
    },
  },
  "T-J10": {
    says: "An update of an AI program that breaks off leaves the one that worked before",
    code: ["apps/server/claude-update.ts", "apps/server/engine-install.ts", "apps/server/engine-roots.ts", "apps/server/env-path.ts"],
    cases: {
      "J8.1": ["When the download breaks off half way, the version from before still answers"],
    },
  },
  "T-J9": {
    says: "A spending limit stops routines, and leaves the person what is theirs",
    code: [
      "apps/server/spend.ts", "apps/server/allowance.ts", "apps/server/model-prices.ts", "apps/server/usage-ledger.ts", "apps/server/routes/spend.ts", "apps/server/host/routine-guard.ts", "apps/server/host/routine-quiet-host.ts",
      "apps/server/routine", "packages/shared/spend.ts",
    ],
    cases: {
      "J7.1": [
        "A cap is reached: the chat says so, and the person still gets an answer",
        "After a restart the routine still doesn't start by itself, and nothing is said a second time",
        "Started by hand, it runs",
      ],
      "J7.2": [
        "The weekly allowance is used up: the person's new message is refused with the reason",
        "After a top-up the person and the routines go again, and the routine that was due meanwhile did not run",
        "Used up again, Saver mode opens the person's own chats and no routine",
        "On Monday the routines go again",
      ],
    },
  },
  "T-N1": {
    says: "Nobody gets in without a code, and a device for chats only stays that",
    code: ["apps/server/sessions.ts", "apps/server/request-auth.ts", "apps/server/chat-only-copy.ts", "apps/server/index.ts", "apps/server/live", "apps/server/routes"],
    cases: {
      "N1.1": ["A stranger is refused at every address but the few that let one sign in", "So is a device that was signed out", "So is a website open in a browser on the same computer"],
      "N1.2": ["A code works once", "A code no longer works after five minutes", "After ten wrong codes even the right one is refused for a minute"],
      "N1.3": [
        "A device for chats only writes to a bot, answers its card, makes a routine and changes how the bot looks",
        "It is refused everywhere else, and cannot change what a bot may do",
        "The owner's settings stand neither in what it reads nor in its live view, also after it connects again",
      ],
    },
  },
  "T-N2": {
    says: "A browser linked with a code can chat until it is signed out from another device",
    code: ["apps/server/sessions.ts", "apps/server/request-auth.ts", "apps/server/index.ts", "apps/server/live"],
    cases: {
      "N1.4": ["A browser linked with a code chats and sees the answer live", "Signed out from another device, its live view ends at once and everything it asks for is refused"],
    },
  },
  "T-M1": {
    says: "A bot works on a website in its own browser",
    code: ["apps/server/control/", "apps/server/browser"],
    cases: {
      "M1.1": ["A bot fills in a form on a website, sends it, and reads the result"],
    },
  },
  "T-E4": {
    says: "A bot does a job on a website from memory, and stops when the page has changed",
    code: ["apps/server/control/", "apps/server/browser"],
    cases: {
      "E4.1-again": ["A job done twice on a website is done a third time from memory, with the right result"],
      "E4.1-changed": ["When the page has changed, the job stops before it presses anything wrong, and the bot goes on by itself"],
    },
  },
  "T-M3": {
    says: "A bot in the browser the person has open keeps to its own tabs",
    code: ["apps/server/browser/open-browser/"],
    cases: {
      "M4.1": ["In the browser the person has open, a bot works only in the tabs it opened", "It lets go of them when the person presses Stop", "No web page can use the same road"],
    },
  },
  "T-M4": {
    says: "A bot works on the person's own computers only as far as the person lets it",
    code: ["apps/server/computers/", "apps/server/device-commands.ts", "apps/server/device-link/"],
    cases: {
      "M5.1-ask": ["On a computer set to Ask every time nothing happens before the yes, in Supervised and in Auto"],
      "M5.1-never": ["Set to Never allow, a bot's work there ends at once", "No mode gets round Never allow"],
      "M5.2": ["The work lands on the computer that was chosen, and not on the one the bot lives on", "When that computer is off, the bot says so and does the work nowhere else"],
    },
  },
  "T-N7": {
    says: "Only the person gets at the screen of another own computer",
    code: ["apps/server/screens/"],
    cases: {
      "N6.1": ["A program that a bot runs is refused the screen of another computer, and is not told whether it is shared, while the person's own request goes there"],
    },
  },
  "T-M5": {
    says: "Each bot has its own rented desktop, which sleeps when nobody uses it and is gone after Remove",
    code: ["apps/server/e2b-", "apps/server/computers/e2b-computers.ts", "apps/server/vps-computer.ts"],
    cases: {
      "M6.1": ["Each bot gets a desktop of its own, and only once it uses it", "Used again, a bot wakes its own desktop with its files, and no other bot's"],
      "M6.2": ["A desktop that nobody uses goes to sleep, and a plain message does not wake it", "After Remove every desktop is really gone at the service"],
    },
  },
  "T-O1": {
    says: "A linked phone rings until the person removes it",
    code: ["apps/server/mobile/", "apps/server/sessions.ts"],
    cases: {
      "O1.1": ["A phone that the person removed rings no more, and the other one still does"],
    },
  },
  "T-I3": {
    says: "A secret typed on a card lets the bot go on, and is kept only when the person wants it",
    code: ["apps/server/host/secret-cards.ts", "apps/server/routes/secret-cards.ts", "apps/server/card-seal.ts", "apps/server/bot-logins.ts", "apps/server/host/fill-login-turn.ts", "apps/server/login-fill.ts", "packages/shared/secret"],
    cases: {
      "I1.3": [
        "The bot goes on by itself and signs in with what the person typed",
        "The password stands neither in the chat, an export, a notification, the log, an answer of the server, a file nor what the AI was given",
        "With \"Save to Vault\" off nothing is in the Vault, and the bot cannot sign in with it again",
      ],
    },
  },
  "T-I5": {
    says: "What the person removes is really gone",
    code: ["apps/server/host/api-keys.ts", "apps/server/home/keys.ts", "apps/server/key-items.ts", "apps/server/key-hint.ts", "apps/server/keys-away.ts", "apps/server/config.ts", "apps/server/routes/config.ts", "apps/server/voice/own"],
    cases: {
      "I5.1": ["A bot works with the key that was saved", "The key is shown nowhere in full, only its last four characters", "Removed, it is used no more, also not after a restart"],
      "I5.1-two-computers": ["A key saved on one computer works for a bot on the other", "Removed while that computer is off, it is used on neither"],
      "K4.2": ["Deleted, a voice leaves neither its recording nor its copy on the disk"],
      "K4.2-two-computers": ["Deleted on one computer, a voice is gone from the other too"],
      "K4.2-computer-that-was-off": ["Deleted while the other computer is off, it is gone there as soon as that one is on again"],
    },
  },
  "T-S6": {
    says: "Cleaning up takes only what it named",
    code: ["apps/server/disk-clean.ts", "apps/server/disk-room.ts", "apps/server/bot-files.ts", "apps/server/host/storage-host.ts", "apps/server/routes/bot-files.ts", "packages/shared/storage-api.ts"],
    cases: {
      "S4.1": [
        "Cleaned by hand, only the work files of the chosen chat go",
        "Cleaned by itself, only caches and old temporary files go",
      ],
    },
  },
  "T-N3": {
    says: "The person's own computers find each other, and Home moves to another one",
    code: ["apps/server/device-link", "apps/server/device-bots", "apps/server/device-move", "apps/server/home", "apps/server/home-index", "apps/server/routes/home-plan.ts", "packages/shared/device-link.ts", "packages/shared/device-move.ts", "packages/shared/home.ts"],
    cases: {
      "N2.1": ["A computer of somebody else on the same network is told nothing"],
      "N2.2": ["After Home moves, the main bot's routine and its reminder come from the new Home, once each though the old one is still on"],
      "N2.2-check-in": ["After Home moves and the check-in is switched on there, it comes from the new Home, once though the old one is still on"],
    },
  },
  "T-I4": {
    says: "The person takes over a bot's browser, signs in and gives it back",
    code: [
      "apps/server/browser", "apps/server/browser-live.ts", "apps/server/browser-runtime.ts", "apps/server/computer-control.ts", "apps/server/host/sign-in", "apps/server/routes/browser-viewers.ts", "apps/server/routes/sign-in",
      "apps/web/src/components/organisms/computers", "apps/web/src/components/organisms/message-cards/SignIn", "apps/web/src/lib/browser", "apps/web/src/lib/sign-in.ts", "packages/shared/sign-in-request.ts", "packages/shared/browser-held.ts",
    ],
    cases: {
      "I2.1": ["While the person types, the bot sees nothing of the page and does nothing there", "After Done the bot goes on by itself, signed in"],
      "M2.1-loses-the-connection": ["The person takes over and loses the connection: after a while the bot can go on"],
      "M2.1-walks-away": ["The person takes over and walks away: after a while the bot can go on"],
    },
  },
  "T-I6": {
    says: "Only the person's own app copies the Vault to another computer",
    code: ["apps/server/vault-copy.ts", "apps/server/login-handoff.ts", "apps/server/saved-secrets.ts", "apps/server/login-store.ts", "apps/server/request-auth.ts", "apps/server/own-home.ts", "apps/server/sealed-fields.ts"],
    cases: {
      "I6.1": [
        "The server's own computer, a phone, a chat-only device, a bot and a stranger are refused",
        "The person's own app, signed in there, gets the chosen login and key",
        "Saved on the other computer, a bot there can use both",
      ],
    },
  },
  "T-S1": {
    says: "The new version opens what the last released version saved",
    code: ["apps/server/store.ts", "apps/server/config.ts", "apps/server/message-db.ts", "apps/server/saved-secrets.ts", "apps/server/login-store.ts", "apps/server/home/keys.ts", "apps/server/drivers/claude.ts", "apps/server/permissions"],
    cases: {
      "S1.1": [
        "Every chat, bot and setting is there",
        "The bots still work with their sign-ins to the AIs",
        "The permission rules still count",
        "A bot can still use what is in the Vault",
      ],
    },
  },
  "T-S5": {
    says: "The server updates itself and takes a bad version back",
    code: ["apps/server/self-update", "apps/server/cli-update.ts", "apps/server/update-check.ts", "apps/server/routes/update-check.ts", "apps/server/release-signing.ts", "apps/server/restart.ts", "apps/server/cli.ts", "scripts/bundle-server.mjs"],
    cases: {
      "S3.1-not-signed": ["A package the release key did not sign is not installed"],
      "S3.1": [
        "A new version that does not start is taken back, and the old one runs again with all data",
        "The bad version is not tried again",
      ],
      "S3.2": ["While a bot works the server does not update itself; it waits until the bot is done"],
    },
  },
  "T-S7": {
    says: "The server package that npm installed starts, answers and stops",
    code: ["apps/server/cli.ts", "apps/server/cli-pairing.ts", "apps/server/tako.ts", "apps/server/graceful-shutdown.ts", "scripts/build-npm-package.mjs", "scripts/bundle-server.mjs"],
    cases: {
      "S5.1": [
        "The installed server package starts in an empty home and shows its page",
        "A browser is paired with the code that was printed, and a bot answers",
        "Stopped in the middle of a bot's command, it ends that too and leaves nothing of its own running",
      ],
    },
  },
  "T-S3": {
    says: "A full backup is brought back over a Tako that already has something in it",
    code: ["apps/server/workspace-backup", "apps/server/host/chat-backup.ts", "packages/shared/workspace-backup-client.ts"],
    cases: {
      "S2.1": [
        "Bots, chats, files and memory are the same",
        "Of the settings only about me, language, the settings of coding threads, the feature switches and the browser profiles come along",
        "Routines and web addresses are paused",
        "The keys that were there stay and still go only to their own service, and none comes out of the backup",
        "A copy of what was replaced is kept",
      ],
      "S2.2": ["A wrong password or a damaged file changes nothing"],
      "S2.2-power-cut": ["After a power cut in the middle there is one complete version, the old one or the new one"],
    },
  },
  "T-C1": {
    says: "Two conversations with one bot stay apart",
    code: ["apps/server/routes/tasks.ts", "apps/server/main-thread.ts", "apps/server/store.ts"],
    cases: {
      "C1.1": ["A bot works in two chats at the same time, and each answer lands in its own", "What was said in one the bot is not given in the other"],
    },
  },
  "T-C2": {
    says: "Conversations are deleted",
    code: ["apps/server/routes/tasks.ts", "apps/server/routes/bulk-delete.ts", "apps/server/store.ts", "apps/server/message-db.ts"],
    cases: {
      "C1.2": [
        "Deleted, a conversation is gone with all that was said and sent in it, and the others stay",
        "One in which the bot works stays, also when all are deleted, and the person is told which one",
      ],
    },
  },
  "T-C4": {
    says: "A bot hands work to a thread",
    code: ["apps/server/host/thread-results.ts", "apps/server/routes/internal-threads.ts", "apps/server/thread-result-log.ts", "apps/server/drivers/agents-thread-tools.ts"],
    cases: {
      "C3.1": ["While a thread works on its own, the bot answers the person", "Its result comes back once, and the bot goes on from it"],
      "C3.2": ["Stop on a chat ends the thread it started, and no result of it comes later"],
    },
  },
  "T-A13": {
    says: "A reply fails, or the AI falls silent",
    code: ["packages/shared/failed-turn.ts", "apps/server/turn-outcome.ts", "apps/server/drivers/claude-stored-login.ts", "apps/server/routes/bot-messages.ts"],
    cases: {
      "A9.1": ["When the AI refuses the sign-in, the chat says that it is signed out"],
      "A9.4": ["An AI that falls silent is asked again, and its answer comes once", "When it stays silent the reply ends and says so, and Try again answers"],
    },
  },
  "T-A16": {
    says: "A conversation begins afresh",
    code: ["apps/server/routes/bot-messages.ts", "apps/server/delta-context.ts", "apps/server/compaction-rows.ts"],
    cases: {
      "A11.1": ["After a reset the bot no longer knows what was said before, and still knows what it remembers"],
    },
  },
  "T-A17": {
    says: "A conversation grows too long for the AI",
    code: ["apps/server/context-overflow.ts", "apps/server/compaction-summary.ts", "apps/server/compaction-rows.ts"],
    cases: {
      "A11.2": ["A chat that is too long for the AI is shortened once, and the same message is answered", "What the person said themselves the bot still knows"],
    },
  },
  "T-D1": {
    says: "A new bot",
    code: ["apps/server/routes/bots-create.ts", "apps/server/bot-look.ts", "apps/server/store.ts"],
    cases: {
      "D1.1": ["A bot made with a name and a look stands there once, with that look, also after a restart"],
    },
  },
  "T-D3": {
    says: "A bot's instructions are changed",
    code: ["apps/server/routes/bot-patch.ts", "apps/server/profile-revision.ts", "apps/web/src/lib/soul.ts"],
    cases: {
      "D3.1": ["After a change of its instructions the very next message follows the new ones, and no longer the old"],
    },
  },
  "T-L5": {
    says: "The person and a bot write in one document",
    code: ["apps/server/bot-documents.ts", "apps/server/routes/bot-documents.ts"],
    cases: {
      "L6.1": [
        "What the person changes in a bot's document is saved, and the bot works on from it",
        "A change from a version that is no longer the newest is refused, and the bot's newer words stay",
      ],
    },
  },
  "T-J1": {
    says: "An AI is connected, by key and by signing in",
    code: ["apps/server/routes/model-providers.ts", "apps/server/routes/instances.ts", "apps/server/drivers/claude-login-auth.ts", "packages/shared/model-providers.ts"],
    cases: {
      "J1.1-key": ["A wrong key is refused, the person hears that it is the key, and nothing is half connected", "With the right key a bot answers"],
      "J1.1-sign-in": ["A sign-in that is cancelled, and one with a wrong code, leave the account signed out", "With the right code it is signed in, and a bot answers with that account"],
    },
  },
  "T-J4": {
    says: "Another model is chosen",
    code: ["apps/server/thread-model.ts", "apps/server/routes/bot-patch.ts"],
    cases: {
      "J4.1": ["Another model answers the very next message, and the other bots keep theirs"],
    },
  },
  "T-Q1": {
    says: "The first start",
    code: ["apps/server/default-bot.ts", "apps/server/default-model-selection.ts", "apps/server/config.ts"],
    cases: {
      "Q1.1": ["The bot that waits in an empty Tako answers the first message once an AI is connected"],
      "Q1.2": ["After a restart the welcome that was finished is not begun again"],
    },
  },
  "T-K1": {
    says: "A call to a bot",
    code: ["apps/server/voice/controller.ts", "apps/server/voice/deepgram.ts", "apps/server/voice/call-results.ts", "apps/server/voice/call-task.ts", "apps/server/voice/after-call.ts"],
    cases: {
      "K1.1": [
        "Words go both ways, and what the bot says is heard",
        "A job given on the call is really done, and its result is said on the call",
        "Afterwards the chat has the call, the job and the whole result",
      ],
    },
  },
  "T-K3": {
    says: "A yes on a call allows only the step that was asked about",
    code: ["apps/server/voice/controller.ts", "apps/server/voice/heard.ts", "apps/server/voice/running-call.ts", "packages/shared/call-consent.ts", "packages/shared/live-approval.ts"],
    cases: {
      "K1.3-yes": [
        "A yes said before the question was heard allows nothing, and neither does the bot's own voice from the speaker",
        "A yes that is meant for something else allows nothing",
        "A clear yes to the question allows this one step",
      ],
      "K1.3-stop": ["Stop ends the bot's work, and is not taken for the answer to its question"],
      "K1.3-buying": ["A purchase can't be allowed by voice"],
    },
  },
  "T-J8": {
    says: "What the bots used and what it cost",
    code: ["apps/server/usage-ledger.ts", "apps/server/routes/usage.ts", "apps/server/model-prices.ts"],
    cases: {
      "J6.1": [
        "Each reply is counted once with its tokens and its price, and one that was stopped or failed adds no money",
        "A price that nobody knows is shown as unknown and not as free",
        "After a restart the numbers are the same",
      ],
    },
  },
  "T-C6": {
    says: "A bot works towards a goal",
    code: ["apps/server/group-goal-run.ts", "apps/server/host/one-on-one-goals.ts", "apps/server/routes/bot-messages.ts", "packages/shared/group-goal-run.ts"],
    cases: {
      "C5.1-done": ["It goes on step after step by itself, and says that it is done when it is"],
      "C5.1-limit": ["It stops by itself at its limit of steps, and says so"],
      "C5.1-stop": ["Stop ends it for good"],
    },
  },
  "T-D2": {
    says: "A team from a file",
    code: ["apps/server/package-import.ts", "apps/server/package-export.ts", "apps/server/routes/teams.ts", "packages/shared/package-format.ts"],
    cases: {
      "D2.1-file": ["No key is inside a saved team"],
      "D2.1": [
        "Brought in, its bots are new ones beside the person's, its routines are paused and no app is connected",
        "Broken off halfway, nothing of it is left behind",
      ],
    },
  },
  "T-Q2": {
    says: "Bots from another app",
    code: ["apps/server/package-import.ts", "apps/server/routes/teams.ts"],
    cases: {
      "Q2.1": ["Brought in twice, the new bots stand there once, their routines are paused, and the bots that were there are as before"],
    },
  },
  "T-S8": {
    says: "A script sends a message and waits",
    code: ["apps/server/headless", "apps/server/tako.ts"],
    cases: {
      "S5.2": ["It is told the truth: done with the answer, failed, or that the person is needed", "The same message sent twice stands there once"],
    },
  },
  "T-A18": {
    says: "A word is searched in old chats",
    code: ["apps/server/routes/threads.ts", "apps/server/message-search-query.ts", "apps/server/message-search.worker.ts"],
    cases: {
      "A12.1": ["The hit names the chat and the message, and the chat opens there although that part was not loaded"],
    },
  },
  "T-D7": {
    says: "A bot waits for an answer",
    code: ["apps/server/today.ts", "apps/server/routes/today.ts", "apps/server/routes/inbox.ts", "apps/server/host/place-inbox.ts"],
    cases: {
      "D6.1": ["It stands under Needs you with the chat in which it asked"],
      "F7.2": ["Answered in the inbox, the bot goes on in that chat, and nothing waits any more"],
    },
  },
} as const satisfies Record<string, MappedTest>;

export type TestNumber = keyof typeof MAP;
export type CaseOf<T extends TestNumber> = keyof (typeof MAP)[T]["cases"] & string;
export type LineOf<T extends TestNumber, C extends CaseOf<T>> = (typeof MAP)[T]["cases"][C] extends readonly (infer Line)[] ? Line : never;

export const mapped: Readonly<Record<string, MappedTest>> = MAP;
