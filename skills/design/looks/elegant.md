# Elegant

Fits restaurants, hotels, fashion, jewellery, weddings, wine and anything sold on care and calm.

A thin serif, a great deal of air, and a centre line. Few things on a Screen, each small and exactly placed.

## Colours

| Part | Value |
|---|---|
| Ground | `#f5f0e6`; a deep ground, `#1f2a24`, for one section of a web page or a whole poster |
| Ink | `#1f2a24`; on the deep ground `#f5f0e6` |
| Second line | `#6f6a5d`; on the deep ground `#b9b3a2` |
| Metal | `#9a7a45` for thin lines and one detail. Labels in metal are `#806334` on the ground and `#c0a06a` on the deep ground, as are lines there. Never a filled button |

## Fonts

`Cormorant Garamond` for headlines, names and prices: weight 400, or 500 below 28 pixels, `lineHeight: 1.05`, with one
or two words of a headline in `fontStyle: "italic"`. Any serif text with a figure in it (a price, a date, a time) is in
`Cormorant Infant` instead: the same letters, with a 1 that can't be read as an I. `Jost` for labels and reading: labels are 400, uppercase,
`letterSpacing: "0.22em"`; reading text is 300 with `lineHeight: 1.7`.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline | 40 | 84 to 104 | 130 to 170 |
| Second headline | 28 | 56 | 72 |
| Name or price | 22 | 30 | 44 |
| Reading | 15 | 18, lines up to 460 wide | 24 |
| Label | 10, or 12 in a button | 13 | 18 |

No text is smaller than its label size.

## Spacing and layout

- Centre everything on one line down the middle: `alignItems: "center"` and `textAlign: "center"`. A list keeps the
  centre too: the name, a short line under it, the price under that, and 28 of space before the next. On a web page
  its items stand side by side as centred columns 320 wide; on a phone a list too long for the Screen is two columns.
  The chosen one has a 1-pixel metal frame.
- Edges are wide: 32 on a phone, 200 on a web page, 110 on a poster. Between the sections of a web page 160.
- A label goes above each headline, and a line 1 pixel thick and 48 wide in metal between a headline and its text.
- A web page starts with a row of labels as the menu, the name in the middle of it in `Cormorant Garamond` 30. The
  hero is a label, the headline in two or three centred lines, one sentence, one outlined button, then a picture.
- A poster has a 1-pixel metal frame 40 inside its edges, with everything centred in it: a label at the top, an arch
  picture 270 wide, the headline in the middle third, the date at name size, the facts as labels at the bottom, a
  short metal line between each group.

## Shapes

Square corners, except a picture with an arch: `borderRadius: "999px 999px 0 0"`. Buttons are 52 high with a
`1px solid` border in ink, no fill, and a label inside. A second action is a label with a 1-pixel metal line under
it. No shadows. Icons are rare: `phosphor`, thin weight, 22.

## Pictures

One or two tall photographs, 3 wide to 4 high, quiet and dim, each under an arch or in a plain rectangle. On the deep
ground a picture gets a 1-pixel metal frame 10 pixels outside it, of the same shape. On a phone one arch picture,
200 wide and 230 high, in the centre.

## Avoid

Bold weights, filled or rounded buttons, more than one sentence in a row of reading text, icons beside every line,
anything left-aligned in a centred Screen, and bright colours.
