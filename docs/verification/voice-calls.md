# Voice calls with the built-in voice

The hearing and speaking models that run on the bot's computer: Moonshine hears and
Kokoro-82M speaks. A call through the preset "On this computer" is a mix of these parts
([voice-mode.md](../voice-mode.md)), held by the server like any other call. The models and ONNX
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
  voice's folders of every file, known or not.
- `POST /api/voice/local/speak` answers a WAV; `POST /api/voice/local/transcribe` takes
  a WAV of one spoken turn.
- Without the models a call does not start and downloads nothing: the notice in the
  place of the call offers the download to the computer the chat runs on.
- Voices come out near -16 LUFS: the built-in voice is normalised on the
  harness, and every played clip (read-aloud too) goes through a soft
  compressor and a -1.5 dBFS limiter. A quiet microphone turn is raised before
  it is heard.

## Recipe

```sh
TAKO_VITEST_WORKERS=2 pnpm exec vp test run apps/server/local-voice apps/server/routes/local-voice.test.ts apps/web/src/lib/voice-call apps/web/src/components/organisms/voice/call
# the real models, once downloaded (any TAKO_VOICE_MODELS_DIR that holds them):
TAKO_VOICE_MODELS_DIR=~/Library/Caches/io.github.hoangvu12.tako/voice pnpm exec vp test run apps/server/local-voice/engine.e2e.test.ts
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
