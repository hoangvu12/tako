# Clean

Fits tools people use every day, services that must be trusted at once, and anything where the content is the point.

White paper, black ink, one colour, and a left edge that everything hangs from. What makes it look made is alignment
and empty space, so nothing gets a box that a line or a gap can separate.

## Colours

| Part | Value |
|---|---|
| Ground | `#ffffff`; a second surface `#f5f5f2` for one band or panel |
| Ink | `#141414`; second line `#6b6b66`; hairline `#e4e4df`, or `#d6d6cf` on the second surface |
| Accent | one, chosen for the subject, dark enough for white letters: `#1d4ed8`, `#0f766e`, `#b45309` or `#be123c` |

The accent is on the one main action and at most one more thing per Screen: the current tab, one number, one link.

## Fonts

`Geist` for everything. Weights 400 and 600 only. Headlines get `letterSpacing: "-0.03em"` and `lineHeight: 1.05`.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline | 32 | 64 to 76 | 120 to 150 |
| Section title | 22 | 44 | 56 |
| Name | 17 | 22 | 36 |
| Body | 16 | 18, `lineHeight: 1.55`, lines up to 560 wide | 28 |
| Label | 13, `#6b6b66` | 15 | 20 |

No text is smaller than its label size. A headline over 60 gets a left margin of -0.05 times its size, so that its
letters stand on the edge.

## Spacing and layout

- Every number is a multiple of 8. Inside a group 8 or 16, between groups 48 on a phone, 120 to 160 between the
  sections of a web page.
- One left edge. Text, pictures and buttons start on it, flush left, and the right side of a headline stays empty.
- A web page is 1440 wide with 120 at the sides and 12 columns: text takes 5 or 6 of them, a picture the rest.
- Lists are rows 56 to 64 high with a hairline between them: name left, value right, no box around the row; a row with two
  lines of text is 96 to 128 high. The chosen row has its name in 600 and a check icon after it.
- A poster is the headline at the top left, 96 from the edges, with the date or the one fact that matters as its last
  line in the accent, a wide empty middle, and the facts in three or four columns along the bottom, on a hairline.
  Each column is as wide as its text, and they spread from edge to edge.

## Shapes

Corners 6 on buttons and fields, 4 on pictures, 0 on sections. No shadows and no gradients. Buttons are 48 high: the
main one filled with the accent, the second one plain text with an arrow icon. Icons from `lucide`, 20, `strokeWidth` 1.5.

## Pictures

One photograph per Screen at most, in daylight and with room around its subject, in a plain rectangle that ends on
the column lines. Where no photograph fits, leave the space empty.

## Avoid

Cards with shadows, pill buttons, a tinted background behind every icon, centred text, a second accent colour, and
grey letters lighter than `#6b6b66`.
