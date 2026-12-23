# Soft

Fits wellbeing, sleep, skin care, babies, therapy, journals, gentle finance and anything that should lower the pulse.

Morning light through a curtain. Pale colours that melt into each other, round pillows that float on wide soft
shadows, and round letters in a warm grey.

## Colours

| Part | Value |
|---|---|
| Ground | `linear-gradient(160deg, #fbf3ea 0%, #f3e9f1 55%, #e6eef3 100%)`, cream to a breath of lilac and blue |
| Pillow | `#ffffffb8`, a white you can see through, or `#ffffff` |
| Letters | `#4a4350`; second line `#756d7c`. Never darker than `#4a4350` |
| Tints | peach `#f8cdb4`, lilac `#d9cdf2`, sage `#cfe3d2`, butter `#f6e3a8` |
| Action | `#6f5bb5`, a soft violet: the one filled button, with letters `#ffffff`, and small things such as a link, a check or the filled part of a bar |

## Fonts

`Quicksand` for headlines and numbers, weight 600, `letterSpacing: "-0.02em"`, `lineHeight: 1.15`. `Nunito` for
the rest, 500 for reading with `lineHeight: 1.6`, 700 for names.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline | 30 | 64 to 76 | 110 to 130 |
| Section title | 22 | 48 | 64 |
| Name, and button letters | 17 | 22 | 36 |
| Reading | 15 | 18, lines up to 480 wide | 28 |
| Label, `Nunito` 700, second-line colour | 13 | 15 | 20 |

No text is smaller than its label size.

## Spacing and layout

- Behind everything, two or three blobs: circles of 260 to 600 in a tint with `filter: "blur(70px)"` and
  `opacity: 0.7`, placed with `position: "absolute"` partly outside the Screen. They are the only strong colour.
- Content floats on pillows: corners of 32, padding of 24 to 32, `boxShadow: "0 24px 60px #7b62a01f"`, and no
  border. Fewer and larger pillows are better: one for a whole list, with 20 between its rows and no lines. The
  chosen row lies on a pill in `#d9cdf280`. A pillow as wide as a poster has corners of 64.
- Every row of a list has a tinted circle of 48 at its left with a soft icon or a number in it.
- Edges are 24 on a phone, 120 on a web page, 96 on a poster. Leave 28 between pillows, or 16 on a full phone Screen,
  and 140 between the sections of a web page.
- A web page hero is centred: a small pill with a label, the headline in two lines, one sentence, a button, then one
  wide pillow or a picture below. The next section is two or three pillows of different widths.
- A poster is the ground with large blobs, one pillow in the middle that holds the headline and a sentence, and the
  facts in a row of pills under it.

## Shapes

Corners 32 on pillows and pictures, 20 on small parts, 999 on buttons, chips and bars. Buttons are pills 56 high. A
second button is a white pill with letters in the action colour, or a `#d9cdf280` pill when it lies on a pillow.
Progress is a pill-shaped bar 10 high in a tint
with a part filled in the action colour. Icons from `phosphor`, regular weight, 22, in `#4a4350` or the action colour.

## Pictures

Photographs in soft daylight with pale colours, with corners of 32 and the pillow shadow. Lay a frame in `#fbf3ea66`
over every photograph, and choose the palest there is. A picture may sit in a circle. Where there is none, a group of flat
circles in the tints, overlapping, each with a word or a number in it, carries the Screen.

## Avoid

Black, hard edges, lines between rows, saturated colour on large areas, shadows that are dark or short, uppercase
labels with wide spacing, and more than one filled button on a Screen.
