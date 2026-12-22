# Dark

Fits night-time and premium things: music, film, games, bars, cars, cameras, and apps used in the dark.

A lit object in a dark room. Almost everything is black, one photograph or one glow gives the light, and wide thin
letters sit in it.

## Colours

| Part | Value |
|---|---|
| Ground | `#08090a`; a raised surface `#131517` |
| Glass | `#ffffff0f` with `border: "1px solid #ffffff1f"` and `backdropFilter: "blur(20px)"`, over a picture or a glow |
| Letters | `#f4f2ec`; second line `#9a9a94`; third `#5e5f5c` |
| Light | one for the whole Design, by its subject: `#d6ff3f` lime, `#ffb347` amber, `#62e0ff` ice or `#ff5c7a` coral |

The light colour is on the one action, with letters `#08090a`, on one number, and in the glow. Everything else is
letters on ground: a chosen row has a filled check and bolder letters, the current tab a `#ffffff14` pill. The values
below are written for lime; use your light colour in them.

## Fonts

`Unbounded` for headlines and large numbers: weight 300, `letterSpacing: "-0.03em"`, `lineHeight: 1.05`. `Manrope`
for the rest: 500 for reading, 600 uppercase with `letterSpacing: "0.14em"` for labels.

| | Phone | Web page | Poster |
|---|---|---|---|
| Headline | 30 | 72 to 88 | 110 to 140 |
| Section title | 22 | 48 | 64 |
| Name | 17 | 26 | 40 |
| Large number | 44 | 64 | 200 |
| Reading | 15 | 17, lines up to 480 wide | 26 |
| Label | 11 | 13 | 22 |

## Spacing and layout

- Start with the light: a photograph across the top half or the whole Screen, under
  `linear-gradient(180deg, #08090ad9 0%, #08090a00 32%, #08090acc 63%, #08090a 97%)`, which is dark at the top for a
  menu or status bar and ends in the ground. Or a glow on the ground that fades out inside its section, such as
  `radial-gradient(ellipse at 70% 50%, #d6ff3f38 0%, #d6ff3f00 62%)`. One per Screen or section.
- Headlines stand at the lower left of the picture, on its dark part, flush left, in two lines at most. Move the
  picture with `backgroundPosition` until its subject is above them. A second line on a picture is in the letter
  colour.
- Group things on glass panels with corners of 24 and padding of 20 to 28. Rows inside a panel are parted by
  `1px solid #ffffff14`, not by more panels.
- Leave more empty black than seems right: 24 at the edges of a phone, 96 on a web page, 140 between its sections.
- A phone's bottom bar is a glass pill that floats 20 above the edge, 64 high, with corners of 32.
- A poster is one photograph over everything under the gradient, the day or the one number huge in the light colour
  in its darkest corner, the headline at the lower left, and the facts in one line of labels along the bottom.

## Shapes

Corners 24 on panels, 14 on small parts, 999 on buttons and chips. The main button is a pill 56 high in the light
colour with `boxShadow: "0 0 40px #d6ff3f55"`, the glow in its own colour. Other buttons are glass pills. Icons from
`phosphor`, light weight, 22.

## Pictures

Photographs taken in low light with one bright subject, under the gradient so that they end in black. Small
pictures in a list are squares of 56 with corners of 14, without the gradient, all about equally dark.

## Avoid

Pure `#000000` or `#ffffff`, a second light colour, purple or blue gradients, borders brighter than `#ffffff1f`,
bold headlines, and panels on plain ground with nothing lit behind them.
