# Tako agent notes

Before claiming a server or conversation change works, follow
[`docs/verification/README.md`](docs/verification/README.md). Always launch an
isolated fixture; never verify mutations against the user's live app or data.

## Comments

Write a comment only for what the code cannot say:

- a license or attribution notice;
- a fact forced by something outside this code (a vendor, CLI, OS, browser,
  Electron or protocol behaviour), with its version when it has one;
- the doc comment of a public contract: the wire types in `packages/shared/`, the
  driver interface, the preload bridge, `config.json` fields people edit;
- a link to an upstream issue;
- a security invariant or a known open risk.

Do not narrate what the next line does, restate a name, record history ("used
to", "no longer", PR or issue numbers, plan or slice names: git has it), point
at other files, draw banners or leave commented-out code. When our own code
needs a paragraph to explain a surprise, change the code instead: a better
name, a type, an extracted function, one shared helper. A rule ("never X",
"must match Y") belongs in a type, a test or a lint rule. Never suppress a lint
rule that guards correctness; fix the code.

## Rules and what enforces them

| Rule | Enforced by |
|---|---|
| Try a change for real, always. A new test file is an integration test, a whole-app test or a rule check, and only where a person would notice the fault or where chats, money, sign-ins or data are at stake; extend an existing one first | `newTestFiles` in `scripts/guards.mjs` |
| A new integration or whole-app test stands in `tests/`, knows the server only from outside (its one import from the app is the types of `packages/shared/wire.ts`) and waits for what happens, never for a time | `newTestFiles` in `scripts/guards.mjs`; `scripts/testing/from-outside-rule.mjs`, `no-restricted-globals`, `no-restricted-properties` and `no-restricted-imports` in `vite.config.ts` |
| Every test in `tests/` walks a line of the map, `tests/map/map.ts`, and every line has a test that runs | The types of `mappedTest()` in `tests/base/mapped-test.ts`; `scripts/testing/mapped-tests.ts` |
| A test asserts what a caller gets: no markup or class-name assertions, no reads of source text, no fakes of React or of our own modules, no spies on our own code | `scripts/testing/test-pattern-ratchet.test.ts` |
| A server test that moves the server's clock repeats no check for longer than 30 s; after a move, prefer `clock.happensBy`, which says how late a thing may come on the server's own clock | `scripts/testing/moved-clock-waits.test.ts`; `apps/server/testing/moved-clock.ts` |
| Every way a person can change the app (a server address with its method, a bot's saved field, a setting, a desktop or phone function, a saved choice, a live connection, a menu item, a typed command) says what a bot does about it: an Action, a bot tool, a place the person goes to, or why it is not a person's | `apps/server/testing/ways-in/ways-in.test.ts`, `apps/server/ways-in-page.test.ts`; a bot's fields also by the type of `apps/server/device-move/bot-fields.ts` |
| The list of open gaps, `apps/server/testing/ways-in/open-gaps.json`, only gets shorter | `apps/server/testing/ways-in/ways-in.test.ts` |
| An Action that needs the person names a place from the closed list | The type `DoneIn` in `packages/shared/ways-in.ts` |
| The server says only lines on its one list, `apps/server/server-line-keys.ts`, which the build and the choice of a branch's tests use too; a name is typed, never cast | The type `ServerLineKey`; `scripts/guards.mjs` |
| The page saves a choice only through `apps/web/src/lib/saved.ts` or `saved-databases.ts`, and only `apps/mobile/src/native-platform.ts` talks to the phone | `no-restricted-globals`, `no-restricted-properties`, `no-restricted-imports` and `typescript/no-restricted-types` in `vite.config.ts` |
| A page reads the server through `useRead` and writes through a named action, both in `apps/web/src/state/server-data/`; the places not moved yet, `scripts/server-data/not-moved.json`, only get fewer, and a stream, a download, an answer that may never be remembered or a save the server announces has its reason in `REVIEWED`, `scripts/server-data/rule.ts` | `no-restricted-imports`, `no-restricted-globals` and `no-restricted-properties` in `vite.config.ts`; `scripts/server-data/rule.test.ts`; `scripts/guards.mjs` against the merge base |
| Every Action, bot tool, app tool, browser tool, computer command, kind of chat message and asking card has a row in the one table, `packages/shared/action-kinds.ts`, that says whether it asks and what stays in the chat; a row nothing uses goes | The types in `apps/server/action-catalog/action.ts` and `packages/shared/kinds-of.ts`; `apps/server/action-catalog/kinds.test.ts`; browser tools by `apps/server/browser-tool-shape.test.ts` |
| Every Action that changes something names the label of its button, switch or menu row, or why it has none, and a search for those words shows it in the first five | `apps/server/action-catalog/labels.test.ts` |
| A place a person opens a second time shows what it showed before without asking the server again, and no control moves when an answer comes | `scripts/testing/open-twice.e2e.test.ts`. Rules whose enforcer is a browser test are held on main by the browser pass; `ready.yml` runs no browser test, so run it on the branch when you change what it guards ([docs/ci.md](docs/ci.md#app-in-a-browser-suites)) |
| The list of places that still ask again or move, `scripts/testing/open-twice/open-gaps.json`, only gets shorter | `scripts/testing/open-twice/open-gaps.test.ts` |
| `@ui-sdk/*` is imported only in `apps/web/src/components/atoms/` and `molecules/` | `no-restricted-imports` in `vite.config.ts`; `scripts/design-system/rule.test.ts` |
| An atom or molecule imports no organism and nothing from `state/` | `no-restricted-imports` in `vite.config.ts`; `scripts/design-system/rule.test.ts` |
| No hand-written button, field, popup, tab or switch: the list of those left, `scripts/testing/hand-written-controls.json`, only gets shorter, and a screen places an atom but never restyles it | `scripts/testing/hand-written-controls.test.ts`; `apps/web/src/components/atoms.guard.test.ts`; `scripts/guards.mjs` against the merge base |
| No page style is written as `group-has-*`, `peer-has-*`, `* + *` or `:has(…) > :first-child`, because each applies to any element at all: Chrome then rechecks the whole page on every new chat row | `scripts/guards.mjs`, on every page file a change touches |
| A name the app had before Tako stands only where `ALLOWED` in `scripts/old-names.mjs` says why (a licence, history, another project's address) | `scripts/testing/old-names.test.ts` |

Need a control? [`docs/design-system.md`](docs/design-system.md) lists them. Missing? Build it on
UI SDK in `atoms/` or `molecules/`.

More specific `AGENTS.md` files override this note within their directories.
