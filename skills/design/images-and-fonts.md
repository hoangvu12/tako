# Images, icons, paths and fonts

The server keeps its own copy of every image and font a Design uses, so the Design looks the same when the original is
gone. Copying happens before the block runs. When something can't be copied, the block fails with the reason and
nothing changes.

## Images

```js
({ type: "image", name: "Beach", src: "https://example.com/beach.jpg", width: 342, height: 200, objectFit: "cover", borderRadius: 16 })
```

`src` takes any of these:

- a link to the image itself, not to a page that shows it
- the path of a file in your folder
- the path of a file attached to this chat
- an SVG you write: `"data:image/svg+xml,<svg xmlns=...>...</svg>"`

PNG, JPEG, WebP, GIF and SVG work, up to 20 MB and 50 megapixels. A GIF shows its first picture. An SVG has to hold
everything it needs, and letters in it aren't drawn unless they are paths. One from a project often has `currentColor`
in it: an image takes no colour from the Design, so write the colour into the file, or use its `d` in a `path`.

`Get` returns the name of the copy as `src`, such as `"img_3f9c0a5be1d27746_1600x900.jpg"`, with the size of the image in
it. Use that name to show the same image again, in this Design or another of yours.

Without a `width` and `height` an image has its own size, and with one of them the other follows. Give both together with
`objectFit: "cover"` to fill a box without stretching the image. That cuts its edges off, so a screenshot, a logo, a
chart or a map takes `"contain"`.

An image behind other nodes goes on their frame:

```js
({ type: "frame", name: "Hero", height: 320, padding: 24, backgroundImage: 'url("photos/hero.jpg")', backgroundSize: "cover", backgroundPosition: "center" })
```

`url("...")` takes what `src` takes. To darken the image under white letters, lay a frame with a gradient on it, with
`position: "absolute"` and `inset: 0`.

A map of a real place is an image too, since streets and coasts drawn from memory come out wrong. Streets: the map tiles
of OpenStreetMap, 256 x 256 images laid edge to edge in a frame that cuts them off, with "© OpenStreetMap contributors"
on the map. Countries and regions: an SVG you make in your folder from map data, such as Natural Earth, whose 110m files
are for the whole world and the 50m and 10m ones for a single country. Such data takes a side on disputed borders and
islands: check them for the people who will see the map. Names and pins go on top as nodes.

## Icons

```js
({ type: "icon", icon: "lucide:arrow-right", width: 20, height: 20, color: "#1c1b19" })
```

Icons come by name from two sets, 24 by 24 pixels without a size. A wrong name is an error with close ones.

- `lucide:` has lines, such as `lucide:search` and `lucide:shopping-bag`. `strokeWidth` is 2 without one.
- `phosphor:` has six weights, five of them here: `phosphor:heart`, `phosphor:heart-thin`, `phosphor:heart-light`,
  `phosphor:heart-bold` and `phosphor:heart-fill`. It also has logos, such as `phosphor:github-logo`.

## Paths

```js
({ type: "path", name: "Wave", d: "M0 40 Q90 0 180 40 T360 40 V80 H0 Z", viewBox: "0 0 360 80", width: 360, height: 80, fill: "#669bbc" })
```

A path is one SVG path. `viewBox` is the part of its drawing that fits in the node, as in an `<svg>`. Without a `fill` it is
black, and without a `stroke` it has none.

A path is cut at the edge of its node, so leave room for half its stroke and for the head of an arrow, which is more of
the same path. It has no dashes: a straight dashed line is a frame with a dashed `borderTop`. An arrow doesn't follow
what it points at. Boxes with a `left`, `top`, `width` and `height` of their own give you its ends; for others,
`read_design` with `show: "sizes"` has where they came to lie.

## Fonts

`fontFamily` takes the name of any web font with an open licence, all of Google Fonts among them: `"Playfair Display"`,
`"Space Grotesk"`, `"JetBrains Mono"`. A wrong name is an error with close ones. Fonts such as Helvetica, Arial and SF Pro
aren't open: `"Arimo"` has Arial's widths, and `"Inter"` is close to SF Pro. Of a list with commas the first name counts.

A font that comes in few weights shows the one nearest to `fontWeight`. `fontStyle: "italic"` shows the font's own italic, or
slanted letters when it has none.

Letters that a font lacks come from another by themselves: emoji, signs such as ✕ and ☰, Chinese, Japanese, Korean, Arabic,
Hebrew, Thai and the Indian scripts. Chinese characters without other Japanese or Korean letters beside them get their
simplified Chinese shapes, so name `"Noto Sans JP"`, `"Noto Sans KR"` or `"Noto Sans TC"` for every text in those languages.

## Properties

These come on top of the ones in `commands.md`. An image, an icon and a path also take every property that is for all nodes
there, an image borders, corners and a shadow too, and an icon `color`.

- **image**: a link, a file in your folder, a file attached to the chat, or a "data:" address
- **imageLayer**: one image, such as url("https://example.com/sky.jpg")
- **spot**: one or two of "left", "center", "right", "top", "bottom", pixels and percentages, such as "center" or "50% 0%"
- **coverage**: "cover", "contain", or a width with or without a height, such as "40px" or "100% auto"
- **icon**: the name of a Lucide or Phosphor icon, such as "lucide:arrow-right" or "phosphor:heart-fill"
- **outline**: an SVG path, such as "M4 12h16"
- **viewBox**: four numbers, such as "0 0 24 24"
- **paint**: a CSS colour, or "none"

| Property | Accepts | On | What it is |
|---|---|---|---|
| `src` | image | images | The image, see above |
| `objectFit` | `fill`, `contain`, `cover`, `none`, `scale-down` | images | How it fills its box. `fill` without one, which stretches it |
| `objectPosition` | spot | images | Where it lies in the box. The middle without one |
| `backgroundImage` | imageLayer | frames | It lies on the `background`. A gradient written here goes into `background` instead |
| `backgroundSize` | coverage | frames | The image's own size without one |
| `backgroundPosition` | spot | frames | The top left corner without one |
| `backgroundRepeat` | `repeat`, `repeat-x`, `repeat-y`, `no-repeat` | frames | `repeat` without one |
| `icon` | icon | icons | |
| `d` | outline | paths | |
| `viewBox` | viewBox | paths | |
| `fill` | paint | paths | |
| `fillRule` | `nonzero`, `evenodd` | paths | |
| `stroke` | paint | paths | |
| `strokeWidth` | number | icons, paths | In the units of the drawing, 1 without one on a path |
| `strokeLinecap` | `butt`, `round`, `square` | paths | |
| `strokeLinejoin` | `miter`, `round`, `bevel` | paths | |
