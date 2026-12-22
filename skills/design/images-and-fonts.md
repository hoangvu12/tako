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
everything it needs, and letters in it aren't drawn unless they are paths.

`Get` returns the name of the copy as `src`, such as `"img_3f9c0a5be1d27746_1600x900.jpg"`, with the size of the image in
it. Use that name to show the same image again, in this Design or another of yours.

Without a `width` and `height` an image has its own size, and with one of them the other follows. Give both together with
`objectFit: "cover"` to fill a box without stretching the image.

An image behind other nodes goes on their frame:

```js
({ type: "frame", name: "Hero", height: 320, padding: 24, backgroundImage: 'url("photos/hero.jpg")', backgroundSize: "cover", backgroundPosition: "center" })
```

`url("...")` takes what `src` takes. The image lies on the frame's `background`.

## Icons

```js
({ type: "icon", icon: "lucide:arrow-right", width: 20, height: 20, color: "#1c1b19" })
```

Icons come by name from two sets, 24 by 24 pixels without a size. A wrong name is an error with close ones.

- `lucide:` has lines, such as `lucide:search` and `lucide:shopping-bag`. `strokeWidth` is 2 without one.
- `phosphor:` has six weights, five of them here: `phosphor:heart`, `phosphor:heart-thin`, `phosphor:heart-light`,
  `phosphor:heart-bold` and `phosphor:heart-fill`. It also has logos, such as `phosphor:github-logo`.

One set for the whole Design looks best.

## Paths

```js
({ type: "path", name: "Wave", d: "M0 40 Q90 0 180 40 T360 40 V80 H0 Z", viewBox: "0 0 360 80", width: 360, height: 80, fill: "#669bbc" })
```

A path is one SVG path. `viewBox` is the part of its drawing that fits in the node, as in an `<svg>`. Without a `fill` it is
black, and without a `stroke` it has none.

## Fonts

`fontFamily` takes the name of any web font with an open licence, all of Google Fonts among them: `"Playfair Display"`,
`"Space Grotesk"`, `"JetBrains Mono"`. A wrong name is an error with close ones. Fonts such as Helvetica, Arial and SF Pro
aren't open: `"Arimo"` has Arial's widths, and `"Inter"` is close to SF Pro.

A font that comes in few weights shows the one nearest to `fontWeight`.

Letters that a font lacks come from another by themselves: emoji, signs such as ✕ and ☰, Chinese, Japanese, Korean, Arabic,
Hebrew, Thai and the Indian scripts. Chinese characters without other Japanese or Korean letters beside them get their
simplified Chinese shapes, so name `"Noto Sans JP"`, `"Noto Sans KR"` or `"Noto Sans TC"` for every text in those languages.

## Properties

| Property | Accepts | On | What it is |
|---|---|---|---|
| `src` | image | images | The image, see above |
| `objectFit` | `fill`, `contain`, `cover`, `none`, `scale-down` | images | How it fills its box. `fill` without one, which stretches it |
| `objectPosition` | place | images | Where it lies in the box. The middle without one |
| `backgroundImage` | `url("...")` | frames | |
| `backgroundSize` | `cover`, `contain`, or a width with or without a height | frames | The image's own size without one |
| `backgroundPosition` | place | frames | The top left corner without one |
| `backgroundRepeat` | `repeat`, `repeat-x`, `repeat-y`, `no-repeat` | frames | `repeat` without one |
| `icon` | name | icons | |
| `d` | path | paths | |
| `viewBox` | four numbers | paths | |
| `fill` | color, or `none` | paths | |
| `fillRule` | `nonzero`, `evenodd` | paths | |
| `stroke` | color, or `none` | paths | |
| `strokeWidth` | number | icons, paths | In the units of the drawing, 1 without one on a path |
| `strokeLinecap` | `butt`, `round`, `square` | paths | |
| `strokeLinejoin` | `miter`, `round`, `bevel` | paths | |

A place is one or two of `left`, `center`, `right`, `top`, `bottom`, pixels and percentages, such as `"center"` or
`"50% 0%"`. An image, an icon and a path also take `width`, `height` and `flexGrow`, an image `borderRadius`, and an icon
`color`.
