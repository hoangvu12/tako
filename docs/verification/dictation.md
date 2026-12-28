# Dictation

## Through a service, on the home server

```sh
pnpm exec vp test run apps/server/voice/dictation/dictation.test.ts
```

Opens the page's socket and sends it a tone for speech and silence for pauses. All nine
services run against `apps/server/voice/stand-in/dictation.ts`, or a pretend engine for
the models on this computer: words while speaking, words at pauses, the last words after
stop, a refused key, a used-up allowance and a dropped line. The phone page's own
sign-in is in `apps/server/voice/services.e2e.test.ts`. No real service was asked.

## In the message box

The message box's microphone writes what a dictation service hears straight into the draft. The checks below use a
stand-in for the service (`apps/web/src/lib/dictation/stand-in.ts`): no microphone is opened and no service is called.

```sh
pnpm exec vp test run apps/web/src/lib/dictation apps/web/src/components/organisms/composer/Composer.dictation-desktop.test.ts apps/web/src/components/organisms/composer/Composer.dictation.test.ts --maxWorkers=1
TAKO_UI_E2E=1 pnpm exec vp test run scripts/testing/dictation.e2e.test.ts scripts/testing/dictation-app.e2e.test.ts scripts/testing/smoothness.e2e.test.ts --maxWorkers=1
```

By hand, launch the isolated fake-engine browser fixture:

```sh
node --experimental-strip-types scripts/control-tako.ts ui launch --entry dictation
```

Use its printed `ui` handle and `url` for every command. Pick a dictation service on the fixture
(`PATCH <url>/api/voice/settings` with `{"dictationHears":{"from":"deepgram"}}`), click `Dictate` with
`control-tako ui click --ui HANDLE --name Dictate`, then drive the take with `control-tako ui eval --ui HANDLE --js ...`:

```js
window.dictation.take().microphoneLive();                         // the microphone is live: the pill with stop, time and level
window.dictation.take().words("架空の一文目。", "架空の");          // settled words, then words that may still change (faint)
window.dictation.take().words("架空の一文目。 架空の二文目。", "");
window.dictation.take().lastAsked();                                // "nothing", "finish" (Stop, Send) or "cancel" (Esc)
window.dictation.take().done("架空の一文目。 架空の二文目。");       // the last words are in
window.dictation.take().failed("network");                        // or "refused", "allowance", "service"
```

The textarea holds the words as they arrive and nothing is sent by itself. Enter or Send while listening asks the take
to finish and sends once `done` arrives; Esc puts back exactly what the box held before. A failure leaves what was
typed and shows one line inside the box; `scripts/testing/dictation-app.e2e.test.ts` presses that line's button
with the mouse and with Enter, in the whole app, and sees Settings open at Voice. Fetch `messages` with the fixture's
printed URL and bot ID to see what was sent. Stop only the fixture launcher with Ctrl-C to remove its temporary data.

The phone app dictates the same way, through the service or with the phone's own recognizer
(`apps/web/src/lib/dictation/this-device.ts`); `apps/web/src/components/organisms/composer/Composer.dictation.test.ts` covers it. The
rest of this page is about the Mac's speech helper, which calls still use.

## The Mac's speech helper

Apple's on-device Speech implementation can return a completed utterance's
metadata with `isFinal == false`, then reset the transcript on the next
utterance. The native helper forwards that boundary and its audio start time;
Electron accumulates utterances before forwarding a cumulative transcript to
the composer and call views. `partial: false` still means session completion,
so call-mode utterance boundaries do not submit extra turns.

The accumulator accepts cumulative recognizers, repeated boundary callbacks,
empty callbacks, partial corrections and distinct utterances with identical
words. The composer cancels capture on send, explicit stop, manual editing or
thread changes, and rejects late callbacks even before React removes listeners.
Rebuild the native Speech helper with `pnpm build:speech` as well as the
renderer; copying only the renderer does not deliver this fix.

The boundary workaround follows observations in the
[Apple Developer Forums](https://developer.apple.com/forums/thread/762952).
These observations are not a guarantee about every macOS Speech version.
If an OS returns truncated text without boundary metadata or distinguishable
audio timing, it cannot always be distinguished from a legitimate partial
correction. The synthetic fixture does not establish real microphone accuracy,
audio-device behavior, or unlimited native recognition duration. Verify those
manually on the target Mac without sending sensitive speech. Recognition
keeps the existing on-device setting; this fix adds no cloud transcription.

## Local verification record (2026-10-18)

The synthetic browser fixture retained both sentences, ignored an empty
callback, sent one combined message to the fake engine, and kept the textarea
empty after both an old callback and additional speech. Capture was false
after the send arrow. The unit suite also exercises 200 utterance boundaries,
Enter-to-send, manual corrections, thread switching, and recognition failure.
The native microphone itself was not used for this automated check.

A separate local file-only check streamed synthetic Japanese speech with
three-second silent gaps into the native on-device recognizer. It retained
all three utterances through the production Electron transport, preload and
Composer. Sending during recognition stopped capture, and the textarea stayed
empty for twenty seconds afterward. The native callback was unchanged; only
the test helper's microphone input was replaced by real-time file buffers.
This checks actual recognition boundaries, but not physical microphone quality.

## Names (vocabulary)

`apps/web/src/lib/voice-input/vocabulary.ts` builds the names to listen for (the
person's name, their bots, common products) and mends every transcript: spacing
and case always ("Tako" to "Tako", "git hub" to "GitHub"), a near miss
only where this computer's spelling dictionary (`takoDesktop.spellingKnows`)
says the heard word is not a real word ("JitHub", "Sidharth"). The names also
go as hints: the OpenAI-style prompt (OpenAI, Groq, OpenAI-compatible), Apple's
`contextualStrings` (iPhone, and the Mac's older recognizer), Android 13's
biasing strings. Deepgram's key terms are billed extra and are not sent.

Record (2026-12-06): 16 `say` clips with bot, person and product names, scored
for word error, names and sentence boundaries. Mac SpeechAnalyzer 7.9% WER and
10/25 names before, 6.4% and 14/25 after the mend; Moonshine 8.2% and 14/25 to
6.4% and 18/25. No correct word was
changed. Synthetic voices only; a real microphone was not used.
