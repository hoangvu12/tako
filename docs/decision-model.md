# Decision model

dusk bot can use a fast decision model to pick things for your bots. It
answers in a few hundred milliseconds for a fraction of a cent. It never does
the work: it only picks. Two
providers are supported: TypeSafe's [Jev](https://typesafe.ai) (the default)
and a model of your choice on [OpenRouter](https://openrouter.ai).

Everything is in **Settings → Decision model**: the provider, for OpenRouter
the model, one master switch, and that provider's key with **Save** and
**Test**. Each provider keeps its own key, so you can
switch between them without pasting a key again. OpenRouter needs no key here
when you already saved one under **Settings → API keys**: the decision model
uses that one.

## Choosing a provider

- **TypeSafe Jev** is a classifier built for this: it returns calibrated
  probabilities.
- **OpenRouter** routes to one of OpenRouter's own *decisions models* (Jev,
  Perplexity's Decider, Mercury Decide and others), with the default
  `typesafe/jev-1.13` (Jev, billed to your OpenRouter account). They take Jev's
  request as it is and answer in Jev's shape, through OpenRouter's Decisions
  API, and the answer goes through the same checks. Calibration varies by
  model. A general chat model can be
  saved by hand (`openrouterApi: "chat"`): it is asked for a strict JSON
  answer in the same shape through chat completions, and its probabilities
  are its own estimate.

The model list holds decisions models only: a curated set, in the order of
OpenRouter's decisions ranking, that shows only what OpenRouter's public
catalog (`/models?output_modalities=decisions`) still lists, then the rest of
that catalog. Chat models are not offered, though one saved by hand with
`openrouterApi: "chat"` still works. If OpenRouter's catalog cannot be
loaded, Settings shows the curated list and says so. A model saved by id (`decider.openrouterModel`) is
used even if the list does not carry it. **Test** shows how long the model took.

## What it decides today

**Which new email matters.** The proactive inbox asks it about each new email:
the person has to reply, they must not miss it, or it can wait. The question
carries the cleaned sender, subject and preview, what the extraction model read
from them, and the senders the person recently dismissed.

## It fails open

The decision model never blocks or delays a turn beyond its short budget.
With no key, the switch off, the job off, a timeout, a network error, an HTTP
error (401, 429, 529, 5xx), or an answer that does not check out (a choice
that was not offered, a probability that is not a number, a choice that is
not the most likely option), the batch of email waits for the next check. Every answer is validated before it is used, whichever provider
gave it.

OpenRouter adds a few failures of its own, all handled the same way: a model
that answers in something other than the JSON asked for, a 200 response that
carries an error, no host available for the model with the requested
parameters, and 402 when the account is out of credits. **Test** says the
account is out of credits for a 402.

## What is logged

Each call that reaches the model adds one row to
`~/.duskbot/decider-log/YYYY-MM.ndjson` (mode 0600). This is separate
from the approvals log in `decisions/`.

```json
{"at":"…","seam":"inboxTriage","provider":"jev","ok":true,"choice":"reply","pTop":0.94,"margin":0.9,"latencyMs":341,"inputTokens":712,"stateHash":"3f1c…"}
```

With OpenRouter, `provider` is `"openrouter"` and the row also has a
`model` field with the model id that was asked. A row never holds the email's text or the key; a
16-character hash of the state is enough to spot repeats. Failed calls record
the reason (`timeout`, `overloaded`, …) and the HTTP status. Month files are
kept for the approvals log's retention window (180 days by default).
The log stays on this machine: workspace backups leave it out.

## Where the key lives

- **Desktop app:** in the operating system's encrypted store
  (`credentials.bin`), like the other workspace keys. The server receives the
  Jev key as `DUSK_JEV_API_KEY` and the OpenRouter key as
  `DUSK_OPENROUTER_DECIDER_KEY` at start-up; `config.json` keeps only an
  empty placeholder.
- **Server or browser use:** in the server's own `config.json` (mode 0600),
  under `decider.key` (Jev) or `decider.openrouterKey` (OpenRouter).
  `DUSK_JEV_API_KEY` and `DUSK_OPENROUTER_DECIDER_KEY` override them.
- **The OpenRouter key is shared with your OpenRouter models.** The decision
  model uses the first of these it finds:
  1. a key saved here, in **Settings → Decision model** (`decider.openrouterKey`
     or `DUSK_OPENROUTER_DECIDER_KEY`): the optional "use a different key"
     override, which wins so a key saved before sharing keeps working;
  2. the OpenRouter key under **Settings → API keys** (`openrouter.key` or
     `DUSK_OPENROUTER_API_KEY`);
  3. none: it is off until one is saved.

  With the shared key, Settings says **Using your OpenRouter API key** and links
  to **API keys**; the master switch is available without pasting anything, and
  **Test** checks the shared key. Choosing OpenRouter does not turn decisions
  on by itself: the switch stays off until you switch it on. Clearing a key
  saved here falls back to the shared key and leaves the switch as it is.
  Decisions spend from the same OpenRouter account as your OpenRouter
  models. The shared key is sent only to OpenRouter's own address: with an
  `openrouterBaseUrl` set to anything else, only a key saved here is used. If
  the shared key is later removed, a switch left on stops having any effect
  until a key is saved again.

The keys are write-only: `GET /api/config` reports only whether one is saved,
the provider and model, and which switches are on. Engines never inherit
them, and diagnostics exports mask them. Saving a key makes one tiny test
call; a key the provider rejects is not saved. The **Test** button makes the
same call on demand. A Jev decision costs about $0.00003; the test call
costs less. An OpenRouter decision costs whatever the chosen model charges,
usually a similar fraction of a cent.

## What leaves this machine

Each decision sends the state described above to the
selected provider. With OpenRouter that is OpenRouter and the host it routes
the model to, under OpenRouter's privacy settings and your account's data
policy; dusk bot does not set a data-collection preference. Leave it
off for email that must not go there.

## Turning it off

Switch off **Use Jev for fast decisions** (**Use OpenRouter for fast
decisions**), or clear the key (with OpenRouter, clearing it falls back to the
key under **Settings → API keys**, so switch off to stop decisions). To keep it
on but stop sorting email, set `jobs.inboxTriage` to `false`.

## Configuration reference

```json
"decider": {
  "enabled": true,
  "provider": "jev",
  "key": "",
  "baseUrl": "https://api.typesafe.ai",
  "openrouterKey": "",
  "openrouterModel": "typesafe/jev-1.13",
  "openrouterApi": "decisions",
  "openrouterBaseUrl": "https://openrouter.ai/api/v1",
  "jobs": { "inboxTriage": true }
}
```

`provider` is `"jev"`, `"openrouter"` or `"off"`. A config with no
`provider` is Jev, so existing files keep working unchanged. `openrouterKey` is
optional: left empty, the decision model uses the top-level `openrouter.key`.

`baseUrl` points at a Jev-compatible server instead of TypeSafe's. It has no
Settings UI. It must be https, or http to this machine only. Requests go to
`{baseUrl}/v1/systemone` with model `jev-latest`.

`openrouterModel` is an OpenRouter model id (`vendor/model`); unset means
`typesafe/jev-1.13`. `openrouterApi` says which OpenRouter API serves it:
`"decisions"` or `"chat"` (the default for a saved model; the default model is
a decisions one). Settings sets it from the model picked, and saving a model
without it makes it `chat`. `openrouterBaseUrl` points at another
OpenRouter-compatible server instead of OpenRouter, with the same
https-or-loopback rule and no Settings UI; only `openrouterKey` is sent there,
never the key from **Settings → API keys**. A chat model's requests go to
`{openrouterBaseUrl}/chat/completions` with `temperature: 0`, a strict JSON
schema, and `provider.require_parameters`; no `reasoning` option is sent. A
decisions model's go to `/alpha/decisions` beside it (for the default base,
`https://openrouter.ai/api/alpha/decisions`), with Jev's request body. That
API is alpha at OpenRouter and may change. The model list comes from
`GET /api/decider/models`, which needs no key and spends nothing.
