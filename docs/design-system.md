# Design system

Every screen is built from the same parts, in three levels under `apps/web/src/components/`:

- **atoms**: one control or mark each, below;
- **molecules**: a few atoms that belong together, such as a row or a dialog;
- **organisms**: a piece of the app that knows its data, such as the sidebar.

Atoms and molecules stand on [UI SDK](https://ui-sdk.dev) and are the only place that imports it. They take plain values as props. Is a part missing? Build it there.

## See them all

`scripts/testing/design-system-preview.tsx` shows every atom in every state, and every menu, card and message closed and open. This writes its pictures, wide and phone-sized, light and dark:

```sh
TAKO_UI_E2E=1 TAKO_DESIGN_SYSTEM_PICTURES=/tmp/controls pnpm exec vp test run scripts/testing/design-system.e2e.test.ts
```

A new part, look or size goes on that page.

## Atoms

`className` only places an atom (margin, width, position). How it looks is chosen with these:

| Part | For | Looks | Sizes |
|---|---|---|---|
| `Button` | An action in words; `busy` shows a spinner, and with `busyLabel` a word ("Saving…") when the wait is worth naming | `primary` (one per view), `secondary`, `quiet`, `danger` | `row` 28, `window` 32, `card` 36 |
| `IconButton` | An action with an icon; `label` names it | `quiet`, `filled`, `floating`, `primary` | `tight` 24, `row` 28, `window` 32, `card` 36, `large` 40; `square` in rows and strips |
| `TextButton` | A small action inside text | `quiet`, `accent`, `danger` | `small` 12, `label` 13 |
| `Switch` | On or off, at once; return the save from `onCheckedChange`, or pass `busy`, and it shows the new state until the save ends; `disabled` is for what can't be switched now | `tint` for another colour | one |
| `Checkbox` | Yes, no or `"some"`, saved later | `wrong` | one |
| `RadioGroup`, `Radio` | One of a few, each with room for words | | one |
| `SegmentedControl` | One of two to four short words | | `width`: `fit`, `equal` |
| `Tabs`, `TabList`, `TabPanel` | Which view shows below | | one |
| `TextField`, `PasswordField` | One line | `wrong`; `start` and `end` for an icon or a key | `row` 28, `window` 32, `card` 40 |
| `TextArea` | Several lines; `grows` with them | `wrong` | `window`, `card` |
| `Slider` | An amount to drag; `dots` mark stops | `tint` | one |
| `Progress` | Work under way, or `"unknown"` | tones | `thin`, `list` |
| `Meter` | How much is used up | tones | `thin`, `list` |
| `Badge`, `StatusDot` | A state in a word, a state as a dot | tones | dot: `small`, `large` |
| `Spinner`, `Kbd`, `Separator` | Waiting, a key to press, a line | | spinner: `note`, `text`, `icon`, `page` |

On a touch screen each one can be pressed in an area of at least 44 px.

## Menus, cards and messages

In `molecules/`. Each opens above everything else on the page, stays inside the window, closes on Escape and gives the focus back.

| Part | For |
|---|---|
| `Menu` | Actions behind a button. `rows` are plain data: `icon`, `note`, `end`, `checked`, `danger`, `submenu`, `heading`, `startsGroup`; `dense` for long lists. `MenuTrigger` opens it, `MenuContextTrigger` opens it on a right click or a hold |
| `SharedMenu` | One menu for many rows of a list: the row that opens it says what it is about |
| `Dropdown` | One of several values, with groups, notes, previews and `search`; `look`: `pill`, `field`, `bare`. The phone apps draw their own list |
| `Popover` | A small card at a button, with anything in it |
| `say`, `sayWithUndo` | A passing message; one of the same `kind` replaces the last. `<Toast>` shows one for as long as a part is on the page |
| `title=` | Hover text, on any element |

## Tokens

`apps/web/src/styles/tokens.css` names sizes and colours by what they are for, and each skin fills them in.

- Text: `text-note` 11, `text-small` 12, `text-label` 13, `text-body` 14, `text-lead` 15, `text-title` 17, `text-heading` 22, each with its line height.
- Corners: `rounded-square`, `-field`, `-menu`, `-window`, `-card`, `-tile`, `-open-card`.
- Fills: `bg-quiet`, `bg-fill`, `bg-field`, `bg-fill-hover`, `bg-fill-pressed`; `bg-primary` with `text-primary-ink`; `bg-danger-fill` with `text-danger-ink`.
- The bot list: `bg-waiting` and `text-waiting-ink` for a bot that needs you, `bg-main-bot` for the star, `bg-more-unreads` with `shadow-pill` for the button to unread bots, `shade` over a round button under the mouse. These are the same in every skin.
- Layers: `z-raised`, `-bar`, `-drawer`, `-window`, `-dialog`, `-viewer`, `-confirm`, `-cover`.
- Motion: `duration-fast`, `-base`, `-slow`.
