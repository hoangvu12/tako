# Gmail draft creation, send approval and revision

At Full access a connected-app send goes out without a card and without a daily
limit. Below Full access a send asks first: an email shows as a draft card the
person can edit, a message shows its text, anything else shows **Send on your
behalf?**. On Auto the second AI decides, and lets a send through only under a
Never ask rule or when the person gave the exact words and who gets them. An
Allow applies to the pending call, not later sends, and a send the person
declined stays declined in that chat until they write again. Reading and
drafting never ask.

Run the isolated server and bridge regressions:

```sh
pnpm exec vp test run apps/server/trust-controls.e2e.test.ts apps/server/connected-app-tools.e2e.test.ts apps/server/app-door apps/server/outbound-hold.test.ts
```

The trust-controls fixture launches disposable verification servers and points
it at a list of apps whose packages only pass each action on to the test
(`apps/server/testing/fake-apps.ts`). It verifies:

- Below Full access a Gmail send, a Slack message and a direct API call that
  sends each wait on a card. Denial leaves the app untouched and refuses the
  same send again without a new card; approval releases only that call.
- At Full access 27 messages and an email go out in a row with no card.
- The draft tools create one reply draft and update its existing ID while
  retaining the Gmail thread. Repeated creation for the same thread within
  the originating request is refused, including after delegation and resuming.
  Independent requests must still check existing drafts before creating one.
- A saved draft sent below Full access shows the text read from the mailbox,
  and comes back to its card when that text changed in Gmail meanwhile.
- Fresh scope checks run before draft reservations, so a scope refusal does
  not consume a creation attempt, and a scope or turn that ended after the
  person's yes sends nothing.

The door tests verify that an app a bot may only read offers it no draft tools,
and that a saved draft shows its text before it goes out. The fixture retains its server log and a
`.trust-controls.json` evidence file under the temporary verification evidence
directory. Evidence records API requests, responses and provider calls; the
disposable application data is removed on completion.

These checks prove relay enforcement and draft-tool argument mapping. They do
not verify Gmail rendering, the package's reply headers, a real second AI's
judgement or a model's ability to follow natural-language drafting
instructions. Draft revisions use the existing draft ID, not a language-based
prohibition on creating drafts.
