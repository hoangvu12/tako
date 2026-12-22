# Hand-drawn

Fits small makers, cafés, markets, schools, community notices, early ideas and anything that should feel made by a person.

A page from a notebook. Handwriting, pen lines that wobble, notes with arrows, and nothing exactly straight.

## Colours

| Part | Value |
|---|---|
| Paper | `#fbf6ea` |
| Pencil | `#2c2a28`, for letters and every line |
| Red pen | `#e2452a`, for circles, underlines, arrows and notes |
| Blue pen | `#2d5fd0`, for links and second notes |
| Highlighter | `#ffe45c` |

Fill almost nothing. Colour comes from pens on paper, and a filled shape is highlighter or a pale wash such as
`#f3e9cf`.

## Fonts

`Caveat` 700 for headlines, names and notes. `Patrick Hand` for reading, labels and buttons. No bold beyond that, and
no uppercase except one or two words written large.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline | 46 | 110 to 130 | 200 to 260 |
| Section title | 34 | 76 | 96 |
| Name, 36 for the featured one | 28 | 40 | 64 |
| Reading | 18 | 22, lines up to 520 wide | 34 |
| Note, `Caveat` 700 in a pen colour | 22 | 30 | 46 |

## Spacing and layout

- Boxes are drawn with `border: "2px solid #2c2a28"` and four different corners, such as
  `borderRadius: "14px 4px 16px 6px"`, and each is turned a little: between `rotate(-1.2deg)` and `rotate(1.2deg)`,
  a different amount each time.
- Leave things open where you can: a list is lines of handwriting with a wavy pencil line under each, and only the
  thing to act on gets a box.
- Write notes beside the content the way a person would: "try this one!", "new", "only 6 left", each in red pen,
  turned `rotate(-6deg)` or so, with a drawn arrow to what it means.
- A highlighted word has a highlighter frame behind it: `position: "absolute"`, a little wider than the word, two
  thirds of its height, `transform: "skew(-8deg) rotate(-1deg)"`. Place it by the picture.
- Edges are 24 on a phone, 96 on a web page. Spacing is uneven on purpose: 18 here, 26 there.
- A poster is the headline written huge and a little uphill (`rotate(-3deg)`), each line its own text and the second
  one indented, one large doodle, a circled date, and the facts as a handwritten list with drawn ticks or stars.
- The tool's warnings skip parts that are turned or placed by hand, which here is most of them: find what is cut
  off or lies on something else in the picture.

## Shapes

Draw them as `path` nodes with `fill: "none"`, a `stroke` in a pen colour, `strokeWidth` 2.5 to 4 (5 to 7 on a poster), and
`strokeLinecap: "round"`. Write each curve by hand with points a little off, so no two are alike:

- underline: `M2 9 C 40 3, 80 13, 120 6 S 170 10, 198 5` in `viewBox: "0 0 200 14"`
- circle around a word: `M100 6 C 40 2, 4 18, 8 34 C 12 54, 70 60, 120 56 C 170 52, 198 40, 192 24 C 188 10, 140 2, 86 8`
  in `viewBox: "0 0 200 62"`, laid over the word with `position: "absolute"`. A path keeps its proportions, so for a
  longer word write it again in a flatter `viewBox`, such as `"0 0 200 44"`, a fifth wider than the word
- arrow: `M4 30 C 30 6, 70 4, 110 20 M110 20 L 94 8 M110 20 L 92 26` in `viewBox: "0 0 116 36"`
- also stars, ticks, steam, a sun, and the subject itself (a cup, a bag, a jar): a few strokes each, with a pale wash
  shape a little off behind the large ones

Buttons are boxes as above, 56 high, with the label in `Caveat` 28; the main one is filled with highlighter. Icons
from `lucide` with `strokeWidth` 2.5, turned a few degrees.

## Pictures

Doodles first. A photograph is a snapshot stuck on the page: a `8px solid #ffffff` border, turned 2 to 4 degrees,
`boxShadow: "0 2px 6px #2c2a2826"`, and a strip of tape over its top edge (a frame 90 by 26, `#ffe45c99`, turned).

## Avoid

Exact grids, equal spacing, filled coloured cards, shadows other than the snapshot's, more than two pens on a Screen,
and any sans-serif letter.
