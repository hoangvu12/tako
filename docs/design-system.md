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

`className` only places an atom (margin, width, position), except on `Pressable`, `RadioRow`, `CheckboxRow`, `BareField` and `BareTextArea`, whose look is their content's. How it looks is chosen with these:

| Part | For | Looks | Sizes |
|---|---|---|---|
| `Button` | An action in words; `busy` shows a spinner, and with `busyLabel` a word ("Saving…") when the wait is worth naming. `opensOutside` ends it in the arrow that says the page opens outside Tako. `joinsMenu` is for one that ends in a menu's arrow (`MenuArrow`); `later` keeps the arrow's room where a menu may still come | `primary` (one per view), `secondary`, `quiet`, `danger` | `row` 28, `window` 32, `card` 36; `page` 44, the one next step of a whole phone page |
| `MenuArrow` | The arrow beside a `Button` with `joinsMenu`: other ways to do the same thing. `label` names them | `primary` | `card` 36 |
| `ButtonLink` | The same look on a link: a page to open, a file to save, a number to call | as `Button` | as `Button` |
| `ButtonMark` | Only the drawn button, in a whole row that is pressed | as `Button` | as `Button` |
| `PickerPill` | The button that shows what is picked and opens a list to pick another; `mark` stands before the words | | one |
| `IconButton` | An action with an icon; `label` names it. In a bar marked `data-raised` an open one is lighter | `quiet`, `filled`, `floating`, `primary`, `danger` | `tight` 24, `row` 28, `window` 32, `card` 36, `large` 40; `square` in rows and strips |
| `IconLink` | The same look on a link with only an icon: a file to save, a page to open; `label` names it | as `IconButton` | as `IconButton` |
| `TextButton` | A small action inside text | `quiet`, `accent`, `danger` | `small` 12, `label` 13, `inline` as the words around it |
| `TextLink` | A link inside text, underlined: a page that opens in the browser | | the words around it |
| `Pressable` | A whole row, card or picture that acts when pressed; `className` and `style` lay out what is in it | `plain`, `row` | its content |
| `Switch` | On or off, at once; return the save from `onCheckedChange`, or pass `busy`, and it shows the new state until the save ends; `disabled` is for what can't be switched now | `tint` for another colour | one |
| `Checkbox` | Yes, no or `"some"`, saved later | `wrong` | one |
| `ChoiceLabel` | A `Checkbox` or `Radio` as `box` with its words, one line of a list; on touch the whole line is pressed, and the lines stand without a gap (`touch:gap-0`) | | one |
| `CheckboxRow` | A whole row, card or chip that is ticked, several at once; `className` lays out what is in it | | its content |
| `RadioGroup`, `Radio` | One of a few, each with room for words | `wrong` | one |
| `RadioRow` | A whole row or card that is one of a few, inside a `RadioGroup`; `className` lays out what is in it | | its content |
| `CheckboxMark`, `RadioMark` | Only the drawn box or circle, in a whole row that is pressed | `wrong` (circle) | one |
| `SegmentedControl` | One of two to four short words | an option's `hint` shows on hover | `width`: `fit`, `equal` |
| `Tabs`, `TabList`, `TabPanel` | Which view shows below; a tab's `count` stands quieter behind its words | | one |
| `TextField`, `PasswordField` | One line | `wrong`; `start` and `end` for an icon or a key | `row` 28, `window` 32, `card` 40; `page` 44, on a whole phone page and in a phone drawer |
| `BareField`, `BareTextArea` | Text typed in place, without a box: a name in a heading, a search inside a bar, a sentence in a card | | its place |
| `TextArea` | Several lines; `grows` with them | `wrong` | `window`, `card` |
| `Slider` | An amount to drag; `dots` mark stops | `tint` | one |
| `BareSlider` | A place to drag to along a picture of its own, such as a recording's wave | | its content |
| `Progress` | Work under way, or `"unknown"` | tones | `thin`, `list` |
| `Meter` | How much is used up | tones | `thin`, `list` |
| `Badge`, `StatusDot` | A state in a word, a state as a dot | tones | dot: `small`, `large` |
| `Spinner`, `Kbd`, `Separator` | Waiting, a key to press, a line | | spinner: `note`, `text`, `icon`, `page` |

On a touch screen each one can be pressed in an area of at least 44 px. Two areas may meet but never overlap: icon buttons under each other stand `touch:gap-4` apart in size `row`.

## Menus, cards and messages

In `molecules/`. Each opens above everything else on the page, stays inside the window, closes on Escape and gives the focus back.

| Part | For |
|---|---|
| `Menu` | Actions behind a button. `rows` are plain data: `icon`, `note`, `end`, `checked`, `danger`, `submenu`, `heading`, `startsGroup`; `dense` for long lists. `MenuTrigger` opens it, `MenuContextTrigger` opens it on a right click or a hold |
| `SharedMenu` | One menu for many rows of a list: the row that opens it says what it is about |
| `Dropdown` | One of several values, with groups, notes, previews and `search`; `look`: `pill`, `field`, `bare`. The phone apps draw their own list |
| `Popover` | A small card at a button, with anything in it |
| `FoldingList`, `FoldingRow` | A list to pick from whose rows can open to rows of their own; `landsOn` is the row that takes the focus |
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
