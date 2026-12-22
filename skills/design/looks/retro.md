# Retro

Fits food and drink, record shops, barbers, diners, festivals, clothing and anything that trades on good old days.

A printed sign from the 1970s. Fat curly letters, warm ink colours on cream, stripes, suns and badges, all set
around a centre line.

## Colours

| Part | Value |
|---|---|
| Cream | `#f4e7c8`, the ground |
| Brown | `#43281a`, for letters and lines; never black |
| Inks | orange `#d9612e`, mustard `#e5a630`, teal `#2b7c78`, rose `#c9483f` |

A section's ground is cream, brown or one ink. Letters on cream are brown or orange, on brown, teal and rose cream or
mustard, on orange and mustard brown.

## Fonts

`Shrikhand` for headlines, names of things and prices, with `textShadow: "3px 3px 0 #43281a"` when it is in an ink
on cream or `"3px 3px 0 #d9612e"` in cream on brown; make the shadow one twentieth of the font size. `Courier Prime`
for reading, 400 on cream and 700 on any other ground. A text with figures in it gets `letterSpacing: "0.03em"`, so
that a 1 and a 4 don't touch. Labels are `Courier Prime` 700 uppercase with `letterSpacing: "0.18em"`.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline, by its longest word | 44 | 100 to 140 | 150 to 240 |
| Section title | 28 | 72 | 96 |
| Name, price or date | 22 | 34 | 54 |
| Reading | 14 | 17, lines up to 440 wide | 26 |
| Label | 11 | 13 | 20 |

No text is smaller than its label size, in a ticket either.

## Spacing and layout

- Centre on one line down the middle, like a sign: a small label, the headline, a row of stripes, the text.
- Stripes are the rule line of this Look: three or four bands, each 8 to 14 high, in orange, mustard, teal and rose,
  as stacked frames or one `linear-gradient` with hard stops. Put a set between sections and across a poster, without
  the band that has the colour of the ground.
- A sun is a circle in mustard or orange, 200 to 700 across, behind a headline or half-risen from the bottom of a
  block. Rays are a `conic-gradient` with hard stops every 10 degrees (end
  each ray at 9.9, which keeps its edge smooth),
  `from 265deg at 50% 100%`, which stands one ray upright in the middle. Letters on rays are brown without a shadow.
- Things in a list are tickets or badges, not rows: cream with a `3px solid #43281a` border, corners of 16, and inside
  a `1px dashed #43281a` line between the name and the price. The chosen one is filled with mustard and has the
  button's shadow.
- Edges are 20 on a phone, 80 on a web page. A web page's menu is a row of labels with `·` between them.
- A poster is a sun with rays over the upper two thirds, the headline in two lines across it, stripes, and the facts
  in a brown band at the bottom: the date and time in `Shrikhand`, the rest in cream labels.

## Shapes

- Corners 16, pills, circles, and arches (`borderRadius: "999px 999px 0 0"`).
- A frame with a double line: `border: "3px solid #43281a"` and
  `boxShadow: "inset 0 0 0 5px #f4e7c8, inset 0 0 0 7px #43281a"`.
- A badge is a circle of 120 to 200 in an ink with two or three short centred lines in it and a star between them
  (`phosphor:star-fill`).
- Buttons are pills 56 high in orange with brown letters in `Shrikhand` 22 and `boxShadow: "4px 4px 0 #43281a"`. A
  second button is cream with a `3px solid #43281a` border, or the double line on a brown ground.
- Icons from `phosphor`, fill weight, in brown or cream.

## Pictures

Suns, stripes and badges stand in for photographs, and so do small flat scenes under an arch: a sun over hills or
waves in the inks, or the thing itself drawn with a few shapes and a stripe set across it. A photograph, when one is
needed, goes in a circle or under an arch
with a `4px solid #43281a` border, over a stripe set.

## Avoid

White, black, grey, cool blues, thin letters, soft shadows, glass, and layouts pushed to the left edge.
