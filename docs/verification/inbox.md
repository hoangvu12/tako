# The Inbox

## The panel

`apps/web/src/components/organisms/inbox/InboxReading.dom.test.ts` drives the panel as a tab: its count and close, three-line rows with a
question's choices and the recommended one marked, the search, a line read in full with "n of m" and its steps, the bot's
words before it drawn as the chat's Markdown, and a question answered with its choice cards, a number key and a note through
`/api/threads/<id>/respond`, after which the next line opens, or the list when none is left. A password or a sign-in is keyed
by its own card kind and answered with the chat's own card for it.

```sh
pnpm exec vp test run apps/web/src/components/organisms/inbox/InboxReading.dom.test.ts apps/web/src/components/organisms/inbox/InboxPanel.dom.test.ts apps/web/src/components/organisms/inbox/InboxEverywhere.dom.test.ts
```
