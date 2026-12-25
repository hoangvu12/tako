# Voice calls with the built-in voice

A call from a chat's composer with no key or account: the page's microphone
(echo-cancelled by Chromium, so the person can talk over the bot), a turn
detector in the page, Moonshine base hearing on the harness, the bot's normal
turn (marked `via: "call"` with the call's id, and told its reply is spoken),
and Kokoro-82M saying the reply once it is in the chat. The models and ONNX
Runtime, which no package carries (208 MB together on Windows), are downloaded only
when a person asks for them; a download that stopped resumes where it was. They come
from each one's pinned upstream revision, hash-checked. On Windows they include
Microsoft's C++ runtime, unpacked beside the voice, since a new PC may not have it.

## Sub-features

- `GET /api/voice/local` says whether the runtime exists for this computer, the
  download's `size` in bytes, its state, and the voices and speeds. The state is
  `missing`, `downloading` with bytes `received` of `total`, `unfinished` with the same
  two counts when a cut-short download left files here, `ready`, or `failed` (with
  `offline` when there is no connection).
- `POST /api/voice/local/prepare` downloads and warms; `POST /api/voice/local/cancel`
  stops the download, also when none is running, and leaves a finished voice alone;
  `DELETE /api/voice/local` removes the voice (409 while it downloads). Both empty the
  voice's folders of every file, known or not, except the runtime's own files while the
  hearing model from Settings > Voice uses them.
- `POST /api/voice/local/speak` answers a WAV; `POST /api/voice/local/transcribe` takes
  a WAV of one spoken turn.
- A line said on a call carries `voiceCall: { callId }`; the route turns it into
  `via: "call"` and puts the spoken-reply note before the prompt.
- The call bar: the bot, a waveform (bars for whoever talks, dots in silence),
  voice and speed, transcript, mute, hang up. Without the transcript the chat
  steps back behind the bot.
- Talking over the bot dips it at once and stops it after a further 160 ms of
  voice; a short noise only dips it. A turn goes by how finished it sounds
  (`apps/web/src/lib/voice-call/turn-end.ts`): a question as soon as the turn detector
  ends it (about 0.6 s after the last word), a full sentence 0.85 s after, words
  with no ending 1.2 s after, a turn past 22 words (someone thinking out loud)
  1.5 s after, a trailing "and" or "um", or an opener such as "Here's the plan."
  or "I want to workshop an idea", 2.2 s after. Words said before then join the
  same line.
- A reply that lands while the person is still talking waits for them to
  finish; it is never started and then cut off as a barge-in.
- A call hears with Parakeet TDT 0.6B v3 when it is on this computer (picked in
  Settings > Voice), else Moonshine base. Heard names are mended against the
  person's bots, their name and common products (`apps/web/src/lib/voice-input/vocabulary.ts`).
- Without the voice on this computer a call does not start and downloads nothing: the
  new call bar says nothing is set up, the older one is not offered (Take turns is).
- A call's language is the bot's own (Voice chat → Language), else Settings → Voice's,
  else the app's, else the computer's. The built-in voice knows only English, so a call
  in another language never uses it: it hears through the speech service chosen in
  Settings → Voice (`POST /api/tts/transcribe?language=<tag>`, full duplex) and speaks
  with the voice set up in Settings, or is not offered. The bot is told to answer in the
  language it was spoken to in.
- Voices come out near -16 LUFS: the built-in voice is normalised on the
  harness, and every played clip (read-aloud too) goes through a soft
  compressor and a -1.5 dBFS limiter. A quiet microphone turn is raised before
  it is heard.
- Soft connect and hang-up chimes (`apps/web/src/lib/voice-call/chime.ts`), where the
  app's sounds are on; the first words wait for the connect chime.

## Recipe

```sh
TAKO_VITEST_WORKERS=2 pnpm exec vp test run apps/server/local-voice apps/server/routes/local-voice.test.ts apps/server/routes/bot-messages.test.ts apps/web/src/lib/voice-call
# the real models, once downloaded (any TAKO_VOICE_MODELS_DIR that holds them):
TAKO_VOICE_MODELS_DIR=~/Library/Caches/io.github.hoangvu12.tako/voice pnpm exec vp test run apps/server/local-voice/engine.e2e.test.ts
```

By hand, a whole call in headless Chromium with a WAV as the microphone:

```sh
# terminal 1 (TAKO_VOICE_MODELS_DIR crosses into the fixture)
TAKO_VOICE_MODELS_DIR=~/Library/Caches/io.github.hoangvu12.tako/voice FAKE_CLAUDE_STREAM_CADENCE=10:30 \
  FAKE_CLAUDE_REPLIES='["You have two meetings tomorrow."]' \
  node --experimental-strip-types scripts/control-tako.ts ui launch --tool-calls '[]'
# terminal 2: Chromium with --use-fake-ui-for-media-stream --use-fake-device-for-media-stream
# --use-file-for-fake-audio-capture=<16-bit WAV: silence, a question, long silence>, microphone permission granted;
# open previewUrl, click [data-call-button="composer"], read [data-voice-call] for the phase and
# [data-turn-ms] for endpoint,transcribed,sent,firstAudio in ms after the person stopped.
```

Expected: the phase goes connecting, listening, hearing, thinking, speaking,
listening; the chat shows the question "Via call" and the reply.

The same call behind the new call bar, with the models in DIR:

```sh
node --experimental-strip-types scripts/voice-sound-check.ts --models DIR "on this computer"
```

In a packaged app, on any system (its own data and models folders, removed at the end):

```sh
node scripts/smoke-local-voice.mjs release/win-unpacked/Tako.exe --recording FILE.wav --words "what it says"
```

It checks that nothing downloads unasked, that Cancel leaves nothing on disk, that the
voice says a sentence and understands both itself and the recording, and that Remove
frees the space.

## Gotchas

- The UI preview does not reload code from a worktree under `.claude/`
  (vite.config.ts ignores it): restart `ui launch` after a change.
- `echoCancellation: "all"` gave pure silence in headless Chromium 151; the
  call asks plain `true`.
- Playwright's video has no sound; listen to the voice through the samples.

## Last exercised

2026-12-25, a GitHub Windows machine, the packaged app, with Microsoft's C++ runtime on
the machine and again with it taken away: 208 MB downloaded in 6 s, 3.3 s of speech made
in 7 s, both recordings understood.

2026-11-19, macOS on an M5 Pro, headless Chromium 151, fake engine, models
already on the computer. From the person stopping to the bot's first sound:
1,625 ms for a 130-character reply and 1,281 ms for a short one on the desktop
size, 1,628 and 1,481 ms on the phone size (580 ms of it is the end-of-turn
pause, about 100 ms hearing). Saying a reply only once it is in the chat costs
the reply's whole generation time; with a real model that is the model's time
to finish a short spoken answer. Kokoro speaks a short sentence in about 150 ms
and six seconds of speech in about 500 ms; Moonshine hears 3.7 s in about 70 ms.
The samples measure -16.3 to -16.8 LUFS, peaks -0.8 to -1.3 dBTP.

2026-12-06, macOS 27.2 on the M5 Pro, headless Chromium 1255 with a WAV as the
microphone, fake engine, 5 alternating runs per side (first run is warm-up and
left out). Clip "I want to workshop an idea." 1.1 s pause, then a 20-word
question: before, the opener went alone at 0.85 to 1.2 s and the rest became a
second turn in every run; after, one turn in every run. A plain statement went
at 1.2 s with Moonshine (no full stop heard) and at 0.85 s with Parakeet.
Questions unchanged (sent about 0.68 s after the person stopped).
