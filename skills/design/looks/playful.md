# Playful

Fits things for children and families, games, snacks, parties, learning apps and brands that joke.

Fat round letters, five bright colours at once, and shapes that tilt, overlap and stick out past their edges. It looks
cut from coloured paper by someone in a good mood.

## Colours

| Part | Value |
|---|---|
| Ground | `#fff6e0`, cream |
| Ink | `#23204a`, a dark blue used for all letters; never black |
| Five paints | sun `#ffc93c`, pink `#ff6f91`, sky `#4d9de0`, mint `#3bceac`, tomato `#f2542d` |

Use at least four paints on every Screen, each on a large shape. Neighbours never share a paint, nor does a shape
and the ground it lies on. Letters on sun and mint are ink. On tomato they are `#ffffff`, and on pink and sky too
from 40 pixels up; smaller ones there are ink.

## Fonts

`Lilita One` for headlines, numbers and buttons, `lineHeight: 1`. `Fredoka` for the rest, 500 for reading and 600 for
names.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline | 40 | 96 to 120 | 170 to 220 |
| Section title | 28 | 80 | 100 |
| Name | 20 | 28 | 44 |
| Reading | 16 | 20 | 30 |

Give single words of a headline their own paint as inner texts, and turn a headline's frame `rotate(-2deg)`, or
`rotate(-4deg)` on a poster.

## Spacing and layout

- Each item of a list is its own shape in its own paint, with corners of 28 and padding of 20, turned a little:
  `rotate(-1.5deg)`, then `rotate(1deg)`, then `rotate(-0.5deg)`. The chosen one has a round tomato badge with a check
  on its corner.
- Shapes overlap. A round price tag sits on the corner of its card with `position: "absolute"` and `top: -14`; a
  circle of 300 or more lies half outside the Screen behind the headline.
- Edges are 20 on a phone and 72 on a web page and a poster, with 16 to 24 between shapes, or 12 on a full phone Screen.
- A web page hero is a headline at the left over two thirds, and a pile of three or four overlapping shapes at the
  right: circles, a star, a tilted card with a picture. The next section is a row of cards, each in another paint.
- A poster is one paint from edge to edge, the headline huge and tilted across the middle, with three or four shapes
  in other paints around it and the facts in a white pill and stickers at the bottom.

## Shapes

- Circles and pills: `borderRadius: "50%"` and `999`. Cards 28. Nothing has a square corner.
- A sticker is a circle 88 to 140 across in a paint with two short lines of `Lilita One` in it, turned `rotate(8deg)`
  to `rotate(14deg)`.
- A star, a squiggle or a blob is a `path` you write, filled with a paint.
- The subject gets a face: draw the cup, the fruit or the book from circles and paths in flat paints, with two dot
  eyes, a smile and pink cheeks. One large one on a poster, small ones on cards.
- Buttons are pills 60 high in tomato or ink with `boxShadow: "0 6px 0 #23204a33"`.
- Icons from `phosphor`, fill weight, each in a white circle: 24 in 40 on a phone, 28 in 52 on the web, 38 in 68 on a
  poster.

## Pictures

A photograph is cut into a circle or a card with corners of 28, with a `6px solid #ffffff` border, turned a few
degrees, and a sticker overlapping its edge. Drawn shapes and filled icons do most of the work. A shape that leaves
the Screen leaves it by a third or more: a few pixels cut off look like a mistake.

## Avoid

Grey, thin lines, outlines around shapes, everything straight and in a grid, one paint used alone, and small light text.
