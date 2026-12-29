# Voice in Tako

Tako has two kinds of voice calls. In both of them the bot stays the brain: the voice talks,
the bot works.

| Kind | Needs | Hears and speaks through |
| --- | --- | --- |
| Voice service call | A key for the service | The service (Deepgram, Google Gemini, ElevenLabs, OpenAI or Grok), both at once |
| Call through a mix | What each of its parts needs: a key, or an AI that is signed in | Three parts the person puts together: one service hears, an AI in Tako thinks, one service speaks |

The ready-made preset "On this computer" is a mix whose hearing and speaking models run on the
bot's computer ([verification/voice-calls.md](verification/voice-calls.md)). It needs their download.

The call button in the message box opens the one the person chose in Settings, under
Voice. A build made with `VITE_TAKO_VOICE_CALL=0` has no call button.

## Calls through a voice service

```
page                                   home server                        service
apps/web/src/lib/call/                 apps/server/voice/
  press.ts   the one way to call         controller.ts  one call at a time
  link.ts    what the screen reads       registry.ts    the services
  relay.ts   microphone up, voice down   contract.ts    what a service is
  player.ts  plays, and counts           deepgram.ts, gemini.ts,           WebSocket
             what was heard              elevenlabs.ts, openai.ts, xai.ts
                                         mixed/         a mix of separate parts
                                         dictation/, thinking/, speaking/  those parts
                                         stand-in/      each one's pretend service
  direct.ts  sound straight to the service, over WebRTC
```

- **The page talks to the home server**, never with the key: sound goes both ways
  over `GET /api/voice/call/:id/sound`, as 16-bit mono PCM (the microphone at
  16 kHz, the voice at the service's rate) with JSON frames between
  (`packages/shared/voice-call.ts`). A service whose sound goes directly to the page
  gets the page's connection offer through the same start route. The page then tells
  who is talking from the loudness of both sides, and takes the words from the
  service's data channel. It holds the call's socket open as well, which is how the
  server knows it is there. A closed or reloaded page ends its call at once. A call whose page
  drops off goes on hold instead: a server-carried one at once, a direct one after 60 seconds.
  On hold its line to the service is closed, and Try again goes on with it for up to 30
  minutes. A call no page ever joined ends after 60 seconds. A lost direct connection cannot
  be joined again: Try again starts a new call.
- **A bot on another computer** is called like one on this one. The call runs on the
  bot's computer, with everything it needs from the bot; the computer the person is at
  passes start, hang-up and sound on over the device link
  (`apps/server/voice/calls-elsewhere.ts`). A computer starts no call while it knows of one
  on itself or a linked computer; two that start at the same moment do not see each other.
  When the other one is lost, the page says which (`bot-away`), and Try again goes on with the
  same call if that computer still holds it. A hang-up it did not get is told again until it
  has, and so is one for a call it still holds that nobody here is on.
- **Voice files belong to the computer the call runs on.** Saved presets and the one in use are
  shared settings, so every device has them; the models are not shared. A call whose computer
  lacks one is refused with its name, and `/api/threads/:id/call-voice`
  (`apps/server/voice/presets/call-voice.ts`) shows, starts and stops the download there.
  Nothing downloads before the person asks, and the phone app never asks.
- **The ready-made "On this computer"** (`callService: "local"`) is a mix like a person's own:
  it hears and speaks with the models on the bot's computer, and Tako thinks.
- **The microphone** is opened in one place (`call/microphone.ts`). Muting sends
  silence, never nothing. Refused and missing are told apart, at the start and when
  the microphone is unplugged or its permission taken away during a call.
- **One contract.** `apps/server/voice/contract.ts` says what a service can do.
  Nothing outside an adapter knows its messages. To add a service, write its
  adapter with its models, list it in `registry.ts`, and add its name and key to
  `packages/shared/voice-services.ts` and `settings.ts`. Then write its stand-in, add
  both to `testing/service-calls.ts` and give the service its own `calls-through-<service>.test.ts`
  and `stays-in-step-<service>.e2e.test.ts` with the files of its other parts beside it: every service passes the same cases.
- **A mix** is one more service to everything outside it: `mixed/service.ts` builds a
  `CallService` out of a hearing, a thinking and a speaking part, and `mixed/mixed-call.ts`
  holds the call: it decides when the person has finished, has the answer thought, and has it
  spoken sentence by sentence. Each part has a contract of its own (`contract.ts` in
  `dictation/`, `thinking/` and `speaking/`), and a new one is listed in that folder's
  registry. The AI that thinks is any that Tako has, in a session of its own with only the
  call's functions. A mix passes the same cases as the services do.
  Before it opens, every key is checked without sending sound, and an engine such as Claude Code has answered once.
  When one answer fails, the voice says so and the call goes on. It ends when the next one
  fails too, or at once when trying again cannot help: a refused key, used-up credit, a
  model or voice that is gone, an AI that is signed out or at its limit.
- **ElevenLabs holds calls only through an agent** in the person's account, and a
  saved key makes none. Either Tako makes a private one, keeps its ids and can remove
  exactly that one again, or the person picks one of their own, which is only ever
  read: it must be private, let a call set its voice and instructions, and have a
  client tool named `delegate` that waits for an answer. Its voice can look things up too
  with a client tool set up like `LOOK_UP` in `apps/server/voice/job-tools.ts`,
  and stay silent when the agent's built-in `skip_turn` is on. The routes are in
  `apps/server/routes/elevenlabs-agent.ts`.
- **The chosen language** goes to each service as that service writes it.
  `apps/server/voice/languages.ts` holds every service's published list; a language
  that is not on it is left for the service to detect. A call in a language the
  service has no voice for (Deepgram: Arabic and Thai), or the picked
  ElevenLabs agent is not set up for, is refused before anything is opened, and the
  start route names that `language` (`CallStartRefusal`). A mix is refused the same way when
  the part that speaks has a list and the language is not on it: Deepgram's voices and the
  picked ElevenLabs model. Grok and OpenAI name
  no language their voices cannot speak, and refuse none.
- **The models** a person can pick come from `GET /api/voice/services/:id/models/:use`,
  where the use is "answering" (it talks on a call), "voice" (it speaks for a call,
  ElevenLabs only) or "hearing" (what a Hears part or dictation can pick). Gemini's call models, Deepgram's answering
  and hearing models and ElevenLabs' answering models are read from the service with the
  saved key, and only those Tako's kind of call or dictation works with are offered. For
  the rest Tako keeps a dated list in the service's `*-models.ts` file (Grok's is in
  `xai.ts`), where a new model is one more line. Deepgram's two price groups are written
  by hand too. Nothing picked means the recommended model. A picked model that left the list gives way to the recommended one and the
  answer says `dropped`; one that is listed and still refused ends the call or the
  dictation with `refusedModel`. The pick stays saved in both cases. A call and a dictation
  never wait for a list: they go by the one last read with the same key, and read it again
  beside them for the next. The server reads the lists of saved picks when it starts. A
  pick no list has spoken for yet is sent as it is.
- **Hearing a voice before it is picked.** A voice in `GET /api/voice/presets/in-use/voices` has a
  sound file of the service's own (`sampleUrl`, ElevenLabs) or says one sentence through
  `POST /api/voice/samples` (`canSaySample`), in its own language when its service lists one.
  Nothing is asked before a press. The sound is kept in the data folder's `cache/voice-samples`, one
  per service, model and voice. A voice on the computer says it through
  `POST /api/threads/:id/voice-sample`, on the computer the chat runs on and only once its files are
  there (`canSaySamples` in `/api/threads/:id/call-voice`). It is said by a program of its own that
  gives way to the one a call uses. OpenAI's voices that only GPT-Live has cannot be heard this way.
- **The pause before an answer and the words to know** are set once for all services.
  Each adapter turns them into its service's own settings, and
  `GET /api/voice/services` says under `acts` where they do something. The agent Tako
  made at ElevenLabs is changed to match, at the start of the next call. An agent of
  the person's own keeps its models, its pause and its words.
- **Handing over a job.** When the person says something that is for the bot, the
  service calls `delegate` with the job written out: what to do and what to come back
  with, in the person's language, with every limit they gave. The bot gets that and never
  the words as they were heard. GPT-Live hands over without a text, so the bot's own AI
  writes it from the call (`call-task.ts`); only when that fails do the heard words go.
  A text over 8000 characters is refused, never cut, and the voice is asked to say it
  more briefly. The voice goes on talking. A job goes to the bot while the call runs,
  0.7 seconds after the voice handed it over (`jobs-on-the-way.ts`), so that the last words
  of the sentence still count for a hang-up, a yes or no, or an answer. One that waits when
  the call ends goes at once, unless an approval is still open.
- **Steering by voice.** A correction said while the bot works is handed over like a job and
  goes to the work that runs. The voice is told so, and not to say that something new started.
- **Hand-overs with nothing new.** A hand-over always goes through when the person said or
  typed something since the last one, in whatever words the voice writes it
  (`hand-overs.ts`). When nothing new was heard, those made before the words were used up go
  through, so one sentence can be several jobs, and then one more. After that nothing starts
  until the person says or types something. A greeting, thanks or "can you hear me" is not
  something new (`small-talk.ts`): a job handed over on nothing else is not started, and the
  voice is asked to answer the person itself. A hand-over without a text needs heard words. It
  is all decided after the 0.7 seconds, so words that arrive late count. A refused one is
  answered with where the work stands and the request to stay silent: Gemini gets the
  answer as `SILENT`, Grok gets no `response.create`, and Tako's ElevenLabs agent has the
  built-in `skip_turn` for it. Deepgram and an own agent without `skip_turn` have only the words.
- **Looking up.** The voice looks things up by itself during the call, and the bot is not woken
  for it. What it can look up is the bot's own reading tools, answered by the same code with the
  bot's identity, chats and limits. `LOOK_UP_AGENT_TOOL_NAMES` in `apps/server/agent-tool-policy.ts`
  is the reviewed list: other bots, threads, earlier chats, saved facts, skills, routines, files,
  the web and more. A reading tool added there reaches the voice too. The Email tools that read
  and the actions of connected apps that only read come with it (`voice/look-ups/doors.ts`).
  `voice/look-ups/bot-reads.ts` shortens the tools' descriptions, refuses every other name, leaves
  out the fields with which a look-up would write a file or wait, gives up after eight seconds and
  cuts an answer at 4,000 characters. Four look-ups are the call's own, because no tool has them:

  | Function | What the voice sees |
  |---|---|
  | `check_on_work` | What this chat does now, its last step, what waits for the person, the last result of the call, the bot's open tasks and those closed in the last seven days, with the state of their pull requests |
  | `look_in_earlier_calls` | Lines spoken on earlier calls with the words asked for |
  | `look_at_commands` | Commands and test runs, how they ended and what they printed last |
  | `look_at_edits` | Changed files with the changed lines, never a whole file |

  The person hears something while it looks: the call's text asks for one short sentence before
  every look-up and hand-over. On a call from separate parts each of those functions also has a
  required `say`, spoken at once when the reply has no words yet and taken out before the look-up
  or job is handled (`voice/mixed/mixed-call.ts`). The voice leaves it empty for a person who
  wants no talk while it works.

  The voice decides itself when to look. After eight look-ups with nothing said by the person it is
  asked to be silent. On a call held in a group chat it has only the call's own four, and they read
  that chat alone. When the bot or some of its chats are on another computer, those four read only
  what this one holds, and the answer says so. Commands and changed files go back seven days. With
  reading typed replies off, what was typed during the call and the answers to it are left out; the
  answers to jobs from the call stay, and so do the commands run and files changed for a typed job.
  What a look-up finds goes to the voice service that holds the call. ElevenLabs keeps functions in
  the person's account, so Tako's agent there has one, `look_up`, and each call brings the list in
  its instructions. GPT-Live calls no functions: it gets the results and short notes on the work as
  they come.
- **Staying silent.** When nothing is wanted from the voice (the person talks to someone else
  or thinks aloud, or there is only noise), it ends its turn without a word: with
  `keep_quiet`, answered the same way as a refused hand-over, and at ElevenLabs with the
  agent's own `skip_turn`. GPT-Live has no function for it and is only told so. Words the voice
  stayed silent about approve nothing and go with no later job, also when they are written down
  late. A job the voice has not spoken of yet is not passed over: it is asked once to say it. A
  silent turn tells no result: the voice is asked for that result once more, at ElevenLabs when the
  person next speaks, because `skip_turn` is not reported. One it still does not tell goes to the
  bot after the call.
- **Wishes for the call.** "Don't talk while you work", "answer shorter" or "speak English" holds
  until the call ends or the person takes it back. The voice reports it with `keep_wishes`
  (`wishes.ts`), the server keeps it with the call and gives it to the voice again: each time it
  has finished talking, with every result or question it is asked to say, and on the next line of
  a call that goes on. Deepgram keeps it in its prompt. While "quiet" is wished, a job handed over
  is answered without asking for a word. GPT-Live, and an own ElevenLabs agent without a client
  tool set up like `KEEP_WISHES`, are only told in their instructions that such a wish holds.
- **What the bot answers.** It says the result on the call with `send_message` and
  `to: "call"`, in one or two plain sentences. It posts in the chat as well when the person
  asks for that, or by itself when links, cards, pictures, tables, maps or structured details
  really help, and not when the person said not to. The chat message goes first, and the
  sentences for the call say that something is in the chat only when it is.
  Both the job and what was said on the call are kept with `via: "call"`, which no chat,
  preview, search or export shows. When the call is over or paused, the same send lands
  in the chat. What the bot sends to the call is said whole. An answer that comes only in the chat
  is told on the call as well, at a pause, for a service that reads lines word for word shortened
  by the bot's own AI once it is over 30 words. Only when that fails are its first two sentences read.
  A result goes into the voice's session once and at once, also while someone talks, and
  the voice is asked to speak about it at the next pause. It counts as asked only once the
  request to speak has gone out: Grok takes none while a function waits for its answer, so there
  the item and the request go out together right after the last answer. When functions leave no gap
  for two seconds, Tako answers the open ones itself. A look-up's answer, and that a job is under
  way when the voice has not said so, then come after the result. A person who speaks before the
  request went out does not end the wait: the request goes out at the next pause.
  Each request to Grok carries a number that Grok names again when the reply starts and ends
  (`metadata`). The result counts as told when the reply with that number first sounds. Until Grok
  has named one reply in the call, any reply that sounds after the request counts instead, once
  five seconds have passed without a named start. Tako asks again when an error arrives before the
  named reply starts, when it does not start within five seconds, or when it brings no sound. An
  error seldom says what it is about, so one about something else is taken for a refusal too, and a
  result can then be heard twice. A request that is refused goes out at most four more times, and its
  words go into the conversation once. A reply that starts and then neither sounds nor ends within
  fifteen seconds is cancelled. A reply that waits for a function holds up a later result for two
  seconds at most.
  At every service but OpenAI, where the model picks the moment, a person who speaks before the
  voice could begin gets the result at the next pause. A result is asked for again at most four times
  after the person spoke first, and once after a turn in which the voice stayed silent. ElevenLabs
  does not report a skipped turn, so there it counts as the person speaking first. After that the
  result stays untold: it goes to the call's next line, or to the bot after the call.
  At Gemini and ElevenLabs a silent answer to a function makes a result untold
  only when the voice has not begun within three seconds of being asked. When the person talks over it,
  the sound stops, the voice is told how much was heard, and the app does not send
  the result again: the voice still knows it.
  A result the voice had not begun to tell when the line dropped, one it was in the middle
  of, and one that came while the call was held are given to the next line once
  (`call-results.ts`). How a result gets there:

  | Service | A result while someone talks | Asked to speak |
  |---|---|---|
  | Deepgram | `UpdatePrompt` with the whole text | `InjectAgentMessage` with the short one, after the answer the voice still owes the person. When the voice spoke in between, one `InjectUserMessage` asks it for everything it has not told yet |
  | Gemini | Content without a turn end, as soon as the voice is not generating, because content cuts it off | Content with a turn end |
  | ElevenLabs | `contextual_update` | `user_message` |
  | OpenAI | `commentary` on the job, at once | The model picks the moment |
  | Grok | A system item | An item and `response.create` |

  An answer to an earlier request also arrives when it comes from a thread the bot
  works on in the background. An engine without `send_message` answers in the chat.
  What a result leaves for the person to do or decide, such as a login to approve, is said first:
  the bot is asked for that order with the job, its short version is written that way, and the
  voice is told so with every result.
- **Typed during a call.** It goes to the bot like any message and to the voice
  (`CallLine.typedInChat`), which is told that the bot has it. The voice gets up to
  40,000 characters, OpenAI's in several appends, and the first two pictures where its
  service takes them on a running call: Gemini (JPEG and PNG) and ElevenLabs, when the
  agent's model takes pictures and the agent takes files. Of any other picture, and of a
  file, it is told that there is one. With reading typed replies off, the voice gets nothing.
- **After the call** the bot is woken once with a line no chat shows (`after-call.ts`):
  the call is over, and the last things the person said since the last job, at most six.
  A job that was still on its way goes first.
  It writes one short message when work still goes on, a follow-up is owed or it gave a
  result on the call, and otherwise ends in silence. The line names the results the
  person did not hear to the end. It is
  not woken after a call on which the person said nothing.
- **Questions and approvals** are read out and answered by voice. A spoken yes or no
  for an approval must be clearly one, and is understood in English only. Words
  heard while the voice still sounds may be its echo and never count as consent. A yes counts once
  the voice handed it over or answered it. ElevenLabs and GPT-Live do not report that their voice
  stayed silent, so there it counts only when handed over. A no counts at once.
- **What was said** is kept on the home computer beside the chat, shown to people
  only (`GET /api/voice/call/:id/words`), and deleted with the chat. A result that went
  to the call alone and was not heard to the end is kept there whole, marked as not heard. The bot's AI reads none
  of it, only the jobs and the last lines it is woken with. On a later call with the same bot the
  voice can search it (`look_in_earlier_calls`), and the lines found go to the voice service of that call.
- **Talking over the voice** silences the page at once. The page reports how many
  milliseconds came out of the speaker, and the voice's words are cut to match. For
  a cut while sound is still arriving the kept words are an estimate.
- **Trouble** has one reason each, and one button (`CallTrouble`): nothing set up,
  key refused, no connection, microphone refused or missing, allowance used up, the
  service failed (in a mix: which service, or the AI that thinks and why), another call is running, the bot's computer or Home out of reach, the
  chat gone, signed out, or a fault in Tako itself.

## Dictation

The page opens `GET /api/voice/dictation` and sends its microphone (16-bit mono PCM at
16 kHz) from that moment. The home server asks the picked service and answers with the
whole take so far, its fixed and its faint part (`packages/shared/voice-dictation.ts`).
`{"type":"finish"}` stops and brings the last words, closing the socket cancels, and a
take ends by itself after five minutes. The services are in
`apps/server/voice/dictation/registry.ts`: Deepgram, ElevenLabs, OpenAI and AssemblyAI
give words while the person speaks; Groq, Sarvam, Soniox, an own speech server and the
models on the home computer give them after each pause.

## Settings and limits

Settings are `voice: { callService, dictationHears, language, models, pause, words }` in
`config.json`. `models` keeps the answering and the voice model picked for a service's own
call. Dictation hears through what hears on calls (the Hears part of the preset in use) until
`dictationHears` names a service and model of its own; with a live voice on calls it needs
that pick. A file saved by version 1.1.0 names a `dictationService` and may hold a hearing
model under `models`: when the server starts, both become `dictationHears`.
A bot keeps one voice per service (`voices`), so going to another service and back
keeps each choice. Before anyone picks a service, the first one with a key (and, for
ElevenLabs, an agent) is used.

Limits: the microphone needs a secure page, so a linked desktop at a plain `http://`
address has none. The phone app's page holds the same calls and shows them on its
message box, as the desktop does.

## Reading aloud

The page asks the home server for sound and the home server holds the key.
`GET /api/config` only says whether a key is saved (`configured`) and whether a voice
is chosen too (`ready`). Speaking without either answers 409: not being set up is not
a service failure.

Bots write for a screen: code, paths, tables, links. `apps/server/tts/speech-text.ts`
says the prose, names the rest and drops the syntax. It splits a reply into
utterances: one request, one clip, and the page fetches the next while one plays.

## Known gaps

- No spend meter. Voice services bill by time or by character.
- No voice service call has been held with a real service, a real microphone and
  loudspeakers yet.
