# Bold

Fits launches, events, sport, music, campaigns and brands that want to be noticed from across the street.

The letters are the picture. Giant condensed capitals fill the width, flat blocks of colour meet without a gap, and
there are three colours in all.

## Colours

| Part | Value |
|---|---|
| Black | `#0c0c0c` |
| Paper | `#f2ede3` |
| Flood | one loud colour for the whole Design, the one the subject suggests: `#ff3b1f`, `#ffd60a`, `#1f44ff` or `#00c46a` |

Every block is filled with one of the three, and its letters are one of the other two. Black on flood and flood on
black for the loudest parts, black on paper where there is reading to do.

## Fonts

`Anton` for headlines, always `textTransform: "uppercase"`, `lineHeight: 0.92`, `letterSpacing: "-0.01em"`. `Archivo`
for the rest, 500 for reading and 800 uppercase with `letterSpacing: "0.04em"` for labels and buttons.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline, from | 96 | 200 | 280 |
| Second headline, from | 40 | 96 | 110 |
| Body | 16 | 20 | 30 |
| Label | 12 | 14 | 22 |
| Button label | 20 | 18 | 28 |

A headline fills its block from edge to edge. Make each line its own text with `whiteSpace: "nowrap"`, one or two
short words each, and give each line the size at which the picture shows it reaching both edges: a short line ends up
much larger than a long one. The sizes above are where to start. Two things to see to in the picture:

- `Anton` has air at its left: a margin of about -0.03 times the size puts a large line on the edge of the small
  text, half of that before a T, an A or a 1.
- A comma touches the line below at 0.92: leave a tenth of the size under that line.

## Spacing and layout

- Blocks touch: `gap: 0` between sections. Neighbours differ in colour. Where the rows of one list share a colour, a
  4-pixel line parts them, black on paper and flood, paper on black.
- Padding inside a block is 20 on a phone, 40 on a web page, 56 on a poster. Small text sits in a corner of a block,
  tight to that padding, far from the headline.
- Split unevenly: two thirds against one third, never halves. The largest block of a Screen holds a headline and
  nothing else, or a headline with one small block set into a corner beside its shortest line.
- Lists are full-width rows: a number in `Anton` 40 at the left, the name in `Anton` 32, the value at the right in the
  same; 56 for all three on a web page. The
  chosen row is black with flood letters.
- A poster is two or three stacked blocks. The date or the main word takes more than half the height.

## Shapes

Square corners everywhere. Buttons are full-width blocks 64 high in black or the flood, with the label at the left
and an arrow icon at the right. Two shapes may join the letters: a circle in the flood colour with a short text in it,
turned `rotate(-8deg)` and laid over the edge where black meets paper, and arrows from `phosphor`, bold weight, 32 or
larger.

## Pictures

None is the usual answer. A photograph, when the subject needs one, fills a whole block edge to edge, and a headline
in paper or flood lies over its lower part, on a `linear-gradient(#0c0c0c00, #0c0c0ccc)`.

## Avoid

Rounded corners, shadows, gradients as decoration, a fourth colour, thin or lower-case headlines, centred blocks of
small text, and white space around a headline that could have been larger.
