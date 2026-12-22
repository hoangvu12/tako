# Editorial

Fits stories, reports, magazines, portfolios, food and travel, and brands that have something to say at length.

A magazine spread. A heavy serif headline, real paragraphs in columns, large photographs with captions, and black
rules that order the page.

## Colours

| Part | Value |
|---|---|
| Paper | `#f6f2ea` |
| Ink | `#161514`; second line `#5d5a54` |
| Red | `#c2261b`, for kickers, numbers and one word. Never a background |
| Rules | ink: 3 pixels above a section, 1 pixel between items |

## Fonts

`Playfair Display` 800 for headlines, `lineHeight: 0.98`, `letterSpacing: "-0.02em"`, with one phrase in
`fontStyle: "italic"` at weight 500. `Source Serif 4` for reading, `lineHeight: 1.5`. `Libre Franklin` 700 uppercase
with `letterSpacing: "0.12em"` for kickers, bylines and buttons.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline | 40 | 104 to 128 | 150 to 190 |
| Second headline | 24 | 40 | 56 |
| Reading | 16 | 19, in columns 300 to 420 wide | 26 |
| Kicker, 13 in a button | 11 | 12 | 18 |
| Caption, `Source Serif 4` italic | 13 | 14 | 18 |
| Big numeral, `Playfair Display` 500 italic, red | 40 | 88 | 120 |

The figures 3, 4, 5, 7 and 9 of `Playfair Display` hang below the line. Keep a big numeral clear of the rule under it
by a fifth of its size, move an italic one right until it stands on the margin, and check both in the picture.

## Spacing and layout

- A web page is 1440 wide with 64 at the sides and 12 columns with 24 between them. Split 8 against 4, or 7 against 5:
  the wide side has the headline or the photograph, the narrow side has a column of text, a list or a caption.
- Every section starts with a 3-pixel rule, and under it a row with a kicker at the left and a number, date or
  issue line at the right. The headline follows, flush left, across most of the width, at headline size in every
  section. The second headline size is for the names of things in it.
- Reading text is real sentences, 40 to 70 words a column, with the first paragraph larger (24 on the web) and a
  byline or source line before it.
- A list is numbered: a big red numeral, the name as a second headline, two lines of text, a 1-pixel rule. Three
  items side by side on the web, with a 1-pixel rule down between them instead of boxes. On a phone a list of things
  to choose is one row each: numeral, name, value, and a square 22 wide that is black with a check when chosen.
- Edges are 20 on a phone, where the first thing is a kicker, a headline and a photograph that runs from edge to edge.
- A poster is a masthead row between rules at the top, a photograph over the upper third from edge to edge, the
  headline under it at the left with the date beside it behind a 1-pixel rule (the day as a big numeral), and the
  facts in three columns with rules between them at the bottom.

## Shapes

Square corners, no shadows, no cards. Buttons are text in `Libre Franklin` with an arrow and a 2-pixel ink line
under them, or a black rectangle 48 high with paper letters for the one main action. Icons are rare: `phosphor`,
regular weight, 18.

## Pictures

Photographs are large and cropped with decision: close on the subject, or wide across 8 columns. Each has a caption
under it with what it shows. Two photographs of unequal size beat three equal ones, and none appears twice in a
Design. A wide, low crop cuts things at its edges: move it with `backgroundPosition` until nothing is half in.

## Avoid

Centred headlines, rounded corners, coloured backgrounds behind sections, icons as decoration, rows of equal cards,
and one-line descriptions where a paragraph belongs.
