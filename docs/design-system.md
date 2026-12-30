# Design system

Every screen is built from the same parts, in three levels under `apps/web/src/components/`:

- **atoms**: one control or mark each, below;
- **molecules**: a few atoms that belong together, such as a row or a dialog;
- **organisms**: a piece of the app that knows its data, such as the sidebar.

Atoms and molecules stand on [UI SDK](https://ui-sdk.dev) and are the only place that imports it. They take plain values as props. Is a part missing? Build it there.

A part that only one area uses lives in that area's folder under `organisms/`, unless it stands on UI SDK. It moves up to `molecules/` when a second area needs it.

## See them all

`scripts/testing/design-system-preview.tsx` shows every atom in every state, every row, card, page head, empty page and failure, the pictures of bots, people, apps and files, and every menu, window and message closed and open. This writes its pictures, wide and phone-sized, light and dark:

```sh
TAKO_UI_E2E=1 TAKO_DESIGN_SYSTEM_PICTURES=/tmp/controls pnpm exec vp test run scripts/testing/design-system.e2e.test.ts
```

A new part, look or size goes on that page, unless it draws nothing by itself or only counts the time.

## Atoms

`className` only places an atom (margin, width, position), except on `Pressable`, `BareButton`, `RadioRow`, `CheckboxRow`, `BareField` and `BareTextArea`, whose look is their content's. How it looks is chosen with these. Sizes are heights in px on a computer; where a finger or a phone drawer gets another one, it stands behind it:

| Part | For | Looks | Sizes |
|---|---|---|---|
| `Button` | An action in words; `busy` shows a spinner, and with `busyLabel` a word ("Saving…") when the wait is worth naming. `opensOutside` ends it in the arrow that says the page opens outside Tako. `joinsMenu` is for one that ends in a menu's arrow (`MenuArrow`); `later` keeps the arrow's room where a menu may still come | `primary` (one per view), `secondary`, `quiet`, `danger` | `tight` 24, 36 on touch, in a line of words; `row` 28, 36 on touch; `lines`, as `row` for words that may need two lines on a phone; `window` 32, 44 on touch and 48 in a phone drawer; `card` 36, 44 on touch; `page` 44, 48 on touch, the one next step of a whole phone page |
| `MenuArrow` | The arrow beside a `Button` with `joinsMenu`: other ways to do the same thing. `label` names them | `primary` | `card` 36, 44 on touch |
| `ButtonLink` | The same look on a link: a page to open, a file to save, a number to call | as `Button` | as `Button` |
| `ButtonMark` | Only the drawn button, in a whole row that is pressed | as `Button` | as `Button` |
| `PickerPill` | The button that shows what is picked and opens a list to pick another; `mark` stands before the words, a `level` quieter behind them. It goes with `usePicker` | | 28, 36 on touch |
| `IconButton` | An action with an icon; `label` names it. In a bar marked `data-raised` an open one is lighter | `quiet`, `filled`, `muted` (filled, but grey until pointed at: the message box's plus and microphone), `floating`, `primary`, `danger`; `bot`, in the colours `botButtonStyle` puts on it or on a part around it | `tight` 24, `row` 28, `window` 32, `card` 36, `large` 40, `page` 44 and 48 under a finger, as high as a field of that size beside it, `corner` 32 and a round 44 in a drawer, `day` 32 and 36 on touch; `square` in rows and strips, for `tight`, `row` and `large` |
| `IconLink` | The same look on a link with only an icon: a file to save, a page to open; `label` names it | as `IconButton` | as `IconButton` |
| `TextButton` | A small action inside text | `quiet`, `accent`, `danger` | by its words: `small` 12, `label` 13 and 15 on a phone, `inline` as the words around it |
| `TextLink` | A link to a page that opens in the browser; `opensOutside` ends it in the arrow that says so | `quiet`, underlined, inside a sentence; `accent`, alone: blue, with a line under the mouse and the keyboard | as `TextButton` |
| `Pressable` | A whole row, card or picture that acts when pressed; `className` and `style` lay out what is in it | `plain`, `row` | its content |
| `BareButton` | A button of the island, the dock or the box for pointing. Those windows load neither the app's styles nor its words, so `className` names a rule of `ambient/ambient.css` or `ambient/point/point.css`. Every other button brings the app's words; the bare fields don't | | its content |
| `Switch` | On or off, at once; return the save from `onCheckedChange`, or pass `busy`, and it shows the new state until the save ends; `disabled` is for what can't be switched now | `tint` for another colour; `BotSwitch` in `molecules/` takes a bot's `color` | 20 high, 32 wide |
| `Checkbox` | Yes or no, saved later | `wrong` | 16 |
| `ChoiceLabel` | A `Checkbox` or `Radio` as `box` with its words, one line of a list; on touch the whole line is pressed, and the lines stand without a gap (`touch:gap-0`) | | `window`, `card` |
| `CheckboxRow` | A whole row, card or chip that is ticked, several at once; `className` lays out what is in it | | its content |
| `RadioGroup`, `Radio` | One of a few, each with room for words; `fades={false}` where it stays as easy to see when it is off | | 16 |
| `RadioRow` | A whole row or card that is one of a few, inside a `RadioGroup`; `className` lays out what is in it | | its content |
| `CheckboxMark`, `RadioMark` | Only the drawn box or circle, in a whole row that is pressed | | 16 |
| `SegmentedControl` | One of two to four short words | an option's `hint` shows on hover | 28, 36 on touch; `width`: `fit`, `equal` |
| `Tabs`, `TabList`, `TabPanel` | Which view shows below; a tab's `count` stands quieter behind its words | | 26, 36 on touch |
| `TextField`, `PasswordField` | One line | `wrong`; in a `TextField`, `start` and `end` for an icon or a key | `row` 28, 36 on touch; `window` 32, 44 on touch and 48 in a phone drawer; `card` 40, 44 on touch; `page` 44, 48 on touch, on a whole phone page |
| `IconTabList`, `IconTab` | Tabs that show only an icon, inside `Tabs`; `label` names each. On a phone they stand in a drawer: only there a finger has 44 | | 28, 36 on touch and 44 in a drawer |
| `BareTabList`, `BareTab` | Tabs with a look of their own, inside `Tabs`: ones that close, or carry a picture | | its content |
| `BareField`, `BareTextArea` | Text typed in place, without a box: a name in a heading, a search inside a bar, a sentence in a card | | its place |
| `TextArea` | Several lines; `grows` with them | `wrong` | `window`, `card` |
| `Slider` | An amount to drag; `dots` mark stops | `tint` | 16, 20 on touch |
| `BareSlider` | A place to drag to along a picture of its own, such as a recording's wave | | its content |
| `Progress` | Work under way, or `"unknown"` | tones | `thin` 4, `list` 6 |
| `Meter` | How much is used up | tones | `thin` 4, `list` 6 |
| `Badge`, `StatusDot` | A state in a word, a state as a dot | tones | badge 20; dot: `small` 6, `large` 8 |
| `Spinner`, `Kbd`, `Separator` | Waiting, a key to press, a line | | spinner: `note` 12, `text` 14, `icon` 16, `page` 24; key 20 |
| `ShortcutHint` | The keys of one of the app's own shortcuts at the end of a menu's row, by its `id`; nothing where it has none | | the row |
| `SteadyLabel` | The words of a button that change: it is as wide as the longest of `words`, so nothing beside it moves | | the words around it |

In Settings, Connect apps and drawers the words outside a field's box line up with the page's other words and with the words typed in the box, so the box sticks out. In a card of the chat a field's box stands in line with the card's other boxes and buttons, and the words outside it (label, hint, red line, link) start where the card's other words start. The place decides it with `--field-row-x` and `--field-words-x` in `apps/web/src/styles/rows.css`, never a screen.

On a touch screen each one can be pressed in an area of at least 44 px. Two areas may meet but never overlap: icon buttons under each other stand `touch:gap-4` apart in size `row`.

## Copying

In `molecules/`: `CopyButton` is a `Button` that copies its `text`, and `CopyIconButton` the same as an `IconButton`. Each says for a moment that it did, in the same width, or that it could not.

## Menus, cards and messages

In `molecules/`. Each opens above everything else on the page, stays inside the window, closes on Escape and gives the focus back.

| Part | For |
|---|---|
| `Menu` | Actions behind a button. `rows` are plain data: `icon`, `note`, `end`, `checked`, `danger`, `submenu`, `heading`, `startsGroup`; `dense` for long lists. `MenuTrigger` opens it, `MenuContextTrigger` opens it on a right click or a hold |
| `SharedMenu` | One menu for many rows of a list: the row that opens it says what it is about |
| `Dropdown` | One of several values, with groups, notes and previews; `look`: `pill`, `field`, `card` 40 in a chat card, `bare`, `heading` (the month and year above a calendar). `start` is an icon before the words; with `onClear` the pick can be taken back; `opensAt` says where a long list starts when nothing is picked. `focusAfterPick` names what takes the focus after a pick. Its rows are built when it opens. The phone apps draw their own list |
| `TimePicker` | A time of day, one every `step` minutes from `min` to `max`; it opens near now. With `onClear` it can be emptied again |
| `NumberField` | A small number with a step down and up beside it; 40, 44 on touch |
| `WeekdayPicker` | Any of the seven days |
| `Popover` | A small card at a button, with anything in it |
| `PickerFrame`, `usePicker` | Where every picker opens: a card at its button, a drawer on a phone and in a narrow window. `usePicker` gives the button (`PickerPill` or a row) and the frame what they need. `hugsItsContent` is a drawer as high as what is in it |
| `DateField` | A date in Tako's own calendar: a card on the computer, a drawer on a phone. The month and the year above the days are lists to jump with, every month has six weeks, today is marked. With `onClear` it can be emptied again; `size` is `card` 40, 44 on touch, or `row` 28, 36 on touch |
| `Notice` | A message that stays where it is about: with a `title` and more to say a card, otherwise a line, all lines of one height. `tone`: `info`; `reached`, for a limit; `danger`, which a screen reader says at once. The last two have a red mark. `icon` or `isWorking` in place of the usual mark, up to two `actions`, `details` to copy, `onDismiss` for a cross |
| `FoldingList`, `FoldingRow` | A list to pick from whose rows can open to rows of their own; `landsOn` is the row that takes the focus |
| `SearchList`, `SearchListField`, `SearchListRows`, `SearchListRow` | A field that finds things of several kinds: the arrows move the mark, Enter picks the marked row. The caller finds the rows and holds the mark; `lateRows` are found ones that come in later, after which the marked row is brought back into view |
| `SearchListBar`, `SearchListGroups`, `SearchListGroup`, `SearchListDenseRow`, `SearchListKeys` | A `SearchList` that is walked through like folders: the bar holds the field and a chip per level, each leading out of it (`steps`); groups have a heading and can show a `count`; a dense row is one line, 40 high, with a path (`where`) that stands under the name on a phone; the last line says what the keys do, only where there is a keyboard |
| `say`, `sayWithUndo` | A passing message; one of the same `kind` replaces the last. `<Toast>` shows one for as long as a part is on the page |
| `title=` | Hover text, on any element |

## Bots, people and icons

Each takes a `size` in px, except `FileKindIcon`, always 24, and `WorkingTimer`, as high as the words around it. In `atoms/`; `TakoPicture`, `TileStack` and `LazyMenuAvatar` in `molecules/`.

| Part | For |
|---|---|
| `BotAvatar` | A bot: its Tako, or its own picture. `animated={false}` in a list. `LazyMenuAvatar` draws it only when its row of a long menu comes into view |
| `BotName`, `BotsCounted` | A bot named in a line of words: its face right before its name, or a stack of up to four faces before "5 bots". The face keeps the line's height, stands still, and gets a white edge in the person's bubble. Both in `tako/BotName` |
| `TakoAvatar` | A Tako that is no bot's; `TakoPicture` is one that stands still, for an empty page or a head |
| `PictureMark` | A small round mark at the lower right corner of a picture that can be changed, only drawn; `className` gives its size and place |
| `UserFace`, `InitialsAvatar` | A person: their photo or their drawn face; two letters where there is neither |
| `Icon` | An icon by its `name`, 16 by itself; `variant="filled"`. `Notice` and the rows take the same names as their `icon`; `SwitchRow` and `NoticeCard` take a drawing from `@/icons` itself, `Button` and `Menu` anything drawn |
| `ServiceTile`, `TileStack` | An app's logo on its tile, or its first letter; several that overlap, with "+2" for the rest |
| `FileKindIcon` | What kind of file a `name` is |
| `InstanceProviderMark` | The mark of an AI service; `subtle` in a list: fainter until the mouse or the keyboard is on its row, which has the class `group` |
| `WorkingDots`, `WorkingTimer` | A bot at work, `size` is one dot; how long it has been |

## Rows, groups and pages

In `molecules/`. A row and a group take their size from where they stand: in Settings, in a bot's panel, on a routine's page or on a phone. The places are in `apps/web/src/styles/rows.css`; a screen never sets a row's size itself.

| Part | For |
|---|---|
| `Card` | A group of rows with its `label`, an `action` beside it, a `hint` under it and a `footnote` below; an `error` takes the footnote's place and keeps its room. `withAbove` when it belongs to the card above it: half the gap. `RowSection` is the same without the surface, `Rows` the surface alone (`look="page"` for a page that is all one text), `CardLabel` the heading alone, `LabelAction` a small action for its end |
| `PanelSections`, `SettingsLook` | The cards of a page under each other, in a panel and in Settings |
| `NavRow` | A row that opens a page; `external` when it opens outside Tako |
| `ItemRow` | A thing with its `value` or its own controls at the end; `error` and `message` say what went wrong with it. `wide` puts a wide control under the words, over the whole row, where the page is narrow; `wholeLine` gives the words the whole line in a narrow window and puts the buttons under them |
| `OpenRow` | A thing that opens and also has controls of its own |
| `SwitchRow`, `SelectRow`, `CheckRow`, `ChoiceRow` | On or off, one from a list, ticked, one of these. In the first two an `error` takes the place of the `hint`. `SwitchRow` with `wholeRow` turns when it is pressed anywhere, as on the phone |
| `CopyRow`, `NoteRow`, `ColRow` | Text to copy, a sentence, anything as high as it needs |
| `FoldRow`, `FoldSection`, `FoldedWords`, `Fold` | A row that opens more rows, a whole section that does, a word in a card that opens the text under it, the moving part alone |
| `HistoryRow` | Something that happened, in a `ul className="contents"`: when, what, and lines with a short name each once it is open; `quiet` when it needs no attention, `failed` for a warning sign, `value` for a short word before the arrow. On a narrow page the time stands under the words |
| `PaneHeader`, `PageIntro`, `BackButton` | A page's title with the way back, and the sentence under it |
| `Heading` | A small heading above a list of a page that is all one text, with a word at its `end`. In Settings and in a panel it is `CardLabel` |
| `SheetPane`, `useSubPage` | A page that opens pages inside itself: `open(id, title)` and `back()`. `WipeStack` is the movement between them |
| `FoldTree` | Steps under steps with the lines between them; what is finished folds away |
| `SearchField` | Search in the list below: a cross empties it, and so does Escape |
| `RichTable`, `TableDialog` | A table that can be sorted, searched, copied and saved, and opened large; an empty window for something else as wide |
| `SavedField`, `SavedTime`, `SavedDate` | A field in a row that saves by itself: words and a time when you leave it, a date at once, and in the phone app a time at once too |
| `GlassScrollFrame`, `GlassBar`, `GlassScroller` | A list that scrolls under a see-through bar at its `top` or `bottom` edge |
| `PhotoStep` | A picture to drag and enlarge inside a round frame |
| `SidePageHead` | The top of a page beside the chat: its title, one sentence `about` it whose place the `error` takes and whose room it keeps, and a switch as its child. With `rename` the title is a field to type in; `wide` puts several controls under the words where the page is narrow. In the phone app the bar above has the title, and with a switch the sentence stands in a row |

## Empty and failed

| Part | For |
|---|---|
| `EmptyNote` | Nothing here yet: one line, one hint, at most one button; without a `title` one quiet line. `look="page"` for a phone's page that is empty altogether; above the words a Tako (`tako`) or a `picture` of your own. `Gone` is the same line for a page whose thing is no longer there |
| `LoadFailed` | It could not be loaded, with Try again. Never leave such a place silent |
| `PageNotLoaded` | The same for a whole list or page that has nothing else to show |
| `UntilLoaded` | A row that holds the place of an answer and turns into `LoadFailed` |
| `NotRefreshed` | Beside a group's heading: what stands here is from before |
| `HeldPlaces`, `RoomBelow` | Rows that hold the places of a list until it comes; room for the rows a shorter list leaves |
| `MissingDevicesLine`, `MissingDevicesRow` | Which of the person's devices this list could not ask |
| `StaysOff`, `OffReason` | Everything in it is off while the bot's device can't be reached, and why |
| `TabBoundary` | Around a tab that may break: the other tabs stay, and this one offers Try again |
| `Problem` | Why something was not saved, in red under the fields; `at` says what it stands among: `fields`, `words`, a `row` or, with no space of its own, `inline`, and `sentence` inside a line of text. In a row it is the row's own `error`, which takes the hint's place so that nothing moves |

## What comes by itself

| Part | For |
|---|---|
| `HoverCard` | More about a link, after a rest of the mouse, with the keyboard or on a long press; what it shows never holds a control |
| `NoticeCard`, `NotNowButton` | A question in the corner of the window that can wait |
| `Reveal`, `StageSwap` | A part that comes and goes, and one that turns into another, without the page jumping |
| `ComposerNoticeSlot`, `TranscriptCardSlot` | The same above the message field, and under a reply |

## Windows

In `molecules/`. While one is open the page behind it takes no press and no focus. It closes on Escape, on a press beside it, on its close button and on the phone's Back, and gives the focus back to what opened it. Put it inside `<WindowPresence>` so that it can play its way out and is not drawn again while it is closed.

| Part | For |
|---|---|
| `Dialog` | A window with a title, a close button and an optional `footer`; on an iPhone the system's own sheet. `dismissible={false}` while it must not close |
| `WindowClose` | The close button of a window that draws its own head; `Dialog` has it already |
| `FormDialog` | A `Dialog` with fields, Cancel and Save; `canSave`, `busy` and `error` say where the save stands. `FormField` is a field in it with its `label` |
| `ConfirmDialog`, `askConfirm` | A question before something that can't be undone. It starts on the safe answer; on an iPhone the system's own alert |
| `Window` | The bare frame, for a window that draws its own inside, such as Settings |

One width per kind (`size`): `question` 360, `form` 440, `list` 560, `page` 900, `wide` 1200 for files, `fit` as wide as what it holds up to 1200, `screen` for viewers.

In the phone app, and in a browser narrower than 640 px, every one but `screen` is a drawer from the bottom edge. It closes on a drag down, stands above the keyboard, and is as high as its content; `page` and `wide` fill the screen. It is the same part with the same slots, so a window needs nothing extra to be one. Where its inside should differ, use the `drawer:` variant, or `InDrawer` when other parts are drawn:

- Buttons and fields of size `window`, the one they have by themselves, are 48 px high. Buttons go in `footer`, where they are as wide as the drawer and under each other, the main one on top. A form that ends in its own buttons puts them in `DRAWER_STUCK_ACTIONS`. A form hides Cancel with `drawer:hidden`, since the X, a drag down and Back mean the same; a question keeps it.
- Rows are 52 px and stand in a card (`DRAWER_CARD`).

The first focus goes to the field with `autoFocus`, else to `data-autofocus`, else to the window itself.

## The windows at the screen's edge

The island, the dock and the box for pointing (`apps/web/src/ambient/`) are pages of their own over the whole screen. They have their own look, in `ambient.css` and `point/point.css`, and load neither Tailwind nor the app's words: their words come from the app in each summary. Their buttons and fields are `BareButton`, `BareField` and `BareTextArea`.

`windows/previews/ambient-fixture.html` on the dev server draws the island and the dock on a pretend desktop. `?scene=` picks what the bots do (the names stand in `ambient/fixture.tsx`), `?display=external` a screen without a notch, `?size=small` or `large` the island's size, `?island=0` only the dock, and `?seen=1` news already seen. `node apps/web/src/ambient/island/notch-layout.check.mjs` measures the open island with 40 bots in a real browser.

## Tokens

`apps/web/src/styles/tokens.css` names sizes and colours by what they are for, and each skin fills them in.

- Text: `text-note` 11, `text-small` 12, `text-label` 13, `text-body` 14, `text-lead` 15, `text-title` 17, `text-heading` 22, each with its line height.
- Corners: `rounded-square`, `-field`, `-menu`, `-window`, `-card`, `-tile`, `-open-card`.
- Fills: `bg-quiet`, `bg-fill`, `bg-field`, `bg-fill-hover`, `bg-fill-pressed`; `bg-primary` with `text-primary-ink`; `bg-danger-fill` with `text-danger-ink`.
- The bot list: `bg-waiting` and `text-waiting-ink` for a bot that needs you, `bg-main-bot` for the star, `bg-more-unreads` with `shadow-pill` for the button to unread bots, `shade` over a round button under the mouse. These are the same in every skin.
- Layers: `z-raised`, `-bar`, `-drawer`, `-window`, `-dialog`, `-viewer`, `-confirm`, `-cover`.
- Motion: `duration-fast`, `-base`, `-slow`.
