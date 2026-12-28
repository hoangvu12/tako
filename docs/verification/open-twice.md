# Opening a place a second time

`scripts/testing/open-twice.ts` opens each place of the app, leaves it and opens it again, in Chrome, on a fixture of two
linked servers, with every reply of the server held back for a second. For each place it says what the second opening asked
the server again, which control moved and by how many pixels on the first and the second opening, and what came late.

Replies are let through 50 ms apart, so a place whose answers race draws every state in between. A duration
that ticks and only gets longer from an edge that stays put does not count as moved while nothing else moves with it; the
table names it.

"(keeps asking)" after an address means a timer: the place asked for it three times or more while it was open, at least
once after an answer had come. A timer slower than a second is not seen.

```sh
node --experimental-strip-types scripts/testing/open-twice.ts --only bot-skills,bot-voice
```

Without `--only` it opens every place. `--runs` is how often each is measured (5), `--slow` how long a reply waits in
milliseconds (1000), `--shots` keeps a picture of each opening before and after the replies, and `--out` is the folder of
`table.md`, `table.json` and the pictures (`.tako-scratch/open-twice`). `TAKO_CDP_CHROME` names the Chrome to use. The
linked servers need all of `127.0.0.0/8`, which macOS does not route.

The places are data in `scripts/testing/open-twice/places.ts`: how to reach one, what opens it, how to leave it, and which
addresses are its own. `asksEveryTimeBecause` says why one may ask again; its controls still stay in place. A place the fixture can't reach is there too, with the reason.

`scripts/testing/open-twice.e2e.test.ts` (with `TAKO_UI_E2E=1`) fails when a place asks again on its second opening or moves
on either. `scripts/testing/open-twice/open-gaps.json` lists the places that still do; fixing one takes its line out.
