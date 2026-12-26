# Voice in Tako

Tako has three kinds of voice calls. In all of them the bot stays the brain: the
voice talks, the bot works.

| Kind | Needs | Hears and speaks through |
| --- | --- | --- |
| Voice service call | A key for the service | The service (Deepgram, Google Gemini, ElevenLabs, OpenAI or Grok), both at once |
| Built-in voice call | Nothing | Models on the home computer ([verification/voice-calls.md](verification/voice-calls.md)) |
| Take turns | A speaking voice | The computer's dictation, then the read-aloud voice |

Voice service calls show only in a build made with `VITE_TAKO_LIVE_CALL=1`. Other
builds use the built-in voice once it was downloaded, and Take turns until then or
where it cannot run (an Intel Mac).

## Calls through a voice service

```
page                                   home server                        service
apps/web/src/lib/call/                 apps/server/voice/
  press.ts   the one way to call         controller.ts  one call at a time
  link.ts    what the screen reads       registry.ts    the services
  relay.ts   microphone up, voice down   contract.ts    what a service is
  player.ts  plays, and counts           deepgram.ts, gemini.ts,           WebSocket
             what was heard              elevenlabs.ts, openai.ts, xai.ts
                                         stand-in/      each one's pretend service
  direct.ts  sound straight to the service, over WebRTC
  turns.ts   the voice on the home computer, turn by turn
```

- **The page talks to the home server**, never with the key: sound goes both ways
  over `GET /api/voice/call/:id/sound`, as 16-bit mono PCM (the microphone at
  16 kHz, the voice at the service's rate) with JSON frames between
  (`packages/shared/voice-call.ts`). A service whose sound goes directly to the page
  gets the page's connection offer through the same start route. The page then tells
  who is talking from the loudness of both sides, and takes the words from the
  service's data channel. It holds the call's socket open as well, which is how the
  server knows it is there: any call ends 60 seconds after its page is gone. A lost
  direct connection cannot be joined again: Try again starts a new call.
- **The voice on the home computer** (`callService: "local"`) holds no call on the
  server: start answers "turns", and the page hears a turn, sends it to the chat and
  reads the answer out. It knows English only.
- **The microphone** is opened in one place (`call/microphone.ts`). Muting sends
  silence, never nothing. Refused and missing are told apart, at the start and when
  the microphone is unplugged or its permission taken away during a call.
- **One contract.** `apps/server/voice/contract.ts` says what a service can do.
  Nothing outside an adapter knows its messages. To add a service, write its
  adapter, list it in `registry.ts`, and add its name and key to
  `packages/shared/voice-services.ts` and `settings.ts`. Then write its stand-in and
  add both to the list in `services.test.ts`: every service passes the same cases.
- **ElevenLabs holds calls only through an agent** in the person's account, and a
  saved key makes none. Either Tako makes a private one, keeps its ids and can remove
  exactly that one again, or the person picks one of their own, which is only ever
  read: it must be private, let a call set its voice and instructions, and have a
  client tool named `delegate` that waits for an answer. The routes are in
  `apps/server/routes/elevenlabs-agent.ts`.
- **The chosen language** goes to each service as that service writes it.
  `apps/server/voice/languages.ts` holds every service's published list; a language
  that is not on it is left for the service to detect. A call in a language the
  service has no voice for (Deepgram: Arabic and Thai), or the picked
  ElevenLabs agent is not set up for, is refused before anything is opened, and the
  start route names that `language` (`CallStartRefusal`). Grok and OpenAI name
  no language their voices cannot speak, and refuse none.
- **Handing over a job.** When the person asks for something the bot must do, the
  service calls `delegate`. The words go into the chat as the person's own, marked
  `via: "call"`, and the voice goes on talking. The bot's answer is told at a pause,
  shortened to at most two sentences for a service that reads lines word for word.
  An answer to an earlier request also arrives when it comes from a thread the bot
  works on in the background.
- **Questions and approvals** are read out and answered by voice. A spoken yes or no
  for an approval must be clearly one, and is understood in English only. Words
  heard while the voice still sounds may be its echo and never count as consent.
- **What was said** is kept on the home computer beside the chat, shown to people
  only (`GET /api/voice/call/:id/words`), and deleted with the chat. The bot never
  sees what the voice said. What the person said and the voice answered by itself
  goes along with the next request, so the bot can follow it.
- **Talking over the voice** silences the page at once. The page reports how many
  milliseconds came out of the speaker, and the voice's words are cut to match. For
  a cut while sound is still arriving the kept words are an estimate.
- **Trouble** has one reason each, and one button (`CallTrouble`): nothing set up,
  key refused, no connection, microphone refused or missing, allowance used up, the
  service failed, another call is running.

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

Settings are `voice: { callService, dictationService, language }` in `config.json`.
A bot keeps one voice per service (`voices`), so going to another service and back
keeps each choice. Before anyone picks a service, the first one with a key (and, for
ElevenLabs, an agent) is used.

Limits: the microphone needs a secure page, so a linked desktop at a plain `http://`
address has none. The phone app's page can open the voice sockets (a call's sound and
`GET /api/voice/dictation`), but has no screen for these calls yet and keeps the
built-in voice.

## Reading aloud

The page asks the home server for sound and the home server holds the key.
`GET /api/config` only says whether a key is saved (`configured`) and whether a voice
is chosen too (`ready`). Speaking without either answers 409: not being set up is not
a service failure.

Bots write for a screen: code, paths, tables, links. `apps/server/tts/speech-text.ts`
says the prose, names the rest and drops the syntax. It splits a reply into
utterances: one request, one clip, and the page fetches the next while one plays.

## Take turns

The dictation helper has no echo cancellation, so the microphone is closed while the
bot speaks, and interrupting is a tap, the Space bar or Escape.

- The helper ends a turn itself: once the words stop changing for 850 ms it stops
  listening and sends the final text. Dictation in the message box has no such limit.
- Steps are read aloud as they happen. The phrase is made once, on the server
  (`tool.spoken`), so the chip and the voice say the same.
- An approval is answered with "yes" or "no"; anything unclear is asked again.
- On Windows `apps/desktop/resources/windows-speech.ps1` uses the built-in
  recognizer, which knows only the installed languages and has not been run on a real
  Windows machine. On Linux the page records and `POST /api/tts/transcribe` sends each
  turn to Fish Audio; without that key there is no Take turns there.
- Leaving the bot's page ends its call, so no microphone stays open. A stop on purpose
  sends no `speech:end`, or listening would start again during the bot's voice.

## Known gaps

- No spend meter. Voice services bill by time or by character.
- No voice service call has been held with a real service, a real microphone and
  loudspeakers yet.
