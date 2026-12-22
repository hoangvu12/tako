# Technical

Fits developer tools, instruments, engineering, science, logistics, finance data and makers who are proud of how.

A data sheet. Monospaced labels, numbers with their units, thin lines that make a grid, and more facts on a Screen
than any other Look would dare. Nothing is rounded and nothing is decoration.

## Colours

| Part | Value |
|---|---|
| Ground | `#eef0ec`, a cool paper; cells that stand out `#ffffff` |
| Ink | `#10140f`; second line `#5c645b` |
| Lines | `1px solid #10140f` for the frame of a block, `1px solid #c3c8c0` inside it, `#3a4139` inside the inverse block |
| Signal | `#ff5a1f`, for the live value, the chosen row and the one action |
| Inverse | one block per Screen may be `#10140f` with letters `#eef0ec` and labels `#8b9489` |

## Fonts

`JetBrains Mono` for labels, numbers, codes, buttons and headlines. `IBM Plex Sans` for sentences only.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline, mono 700, `letterSpacing: "-0.04em"` | 28 | 56 to 72 | 110 to 140 |
| Name, mono 500 | 20 | 28 | 44 |
| Value, mono 500 | 15 | 16 | 30 |
| Sentence, weight 500 | 14 | 16, lines up to 520 wide | 24 |
| Label, mono 500 uppercase, `letterSpacing: "0.08em"` | 10 | 11 | 16 |

## Spacing and layout

- Build each section as a `display: "grid"` frame with a 1-pixel ink border, and give its cells `borderRight` and
  `borderBottom` in the inner line colour. Cells touch: `gap: 0`. Padding in a cell is 12 on a phone, 20 on the web.
- Every value has a label above it, and its unit after it, in its own case: `ROAST TEMP` over `204 °C`, `250 ml`. Use
  the numbers you were given.
  Where the sheet needs more (a batch code, a temperature, a volume), write likely ones, and tell the person which
  are yours.
- Number things: `01`, `02`; `FIG. 2`; a code or batch number, a version, a date as `2026-03-14`, coordinates.
- A strip 32 high across the top of every Screen, and of every section of a web page, holds labels left and right:
  what this is, its number, its state.
- Lists are tables: a header row of labels, rows 40 to 44 high (60 on a poster), numbers right-aligned in their own
  columns, and the chosen row marked by a 3-pixel signal line at its left.
- Edges are 16 on a phone, 48 on a web page, 56 on a poster. Sections are 48 apart, 12 on a phone.
- A poster is the same sheet, large: a strip at the top, the headline at the left with the date beside it in a signal
  cell, a drawn diagram in the inverse block, and a table of the facts.

## Shapes

Square corners. No shadows, no gradients. Buttons are 44 high with square corners: signal with ink letters, or an
ink border with ink letters, the label in mono uppercase between `[` and `]` or after `→`. Small marks in the
corners of a block, as on a drawing: a `+` in mono 12, or two lines 8 long. Icons from `lucide`, 16, `strokeWidth` 1.5.

## Pictures

Drawn, not photographed: a curve as a `path` with a 1.5 stroke (4 on a poster) over grid lines, bars as frames, a
scale with ticks,
each with its axis labelled and a `FIG.` label. A photograph, when one is needed, is small, square-cornered and
framed by a 1-pixel ink line, with a label under it.

## Avoid

Rounded corners, soft colours, large empty areas, sentences where a label and a value would do, centred text and
any icon larger than 20.
