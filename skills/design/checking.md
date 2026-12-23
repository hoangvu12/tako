# Checking the work

This is for what is broken, not for taste: something odd that you meant stays. There are three looks: at the whole, at
each Screen from close, and at the warnings. A Screen you have looked at since its last change needs no second one.

## 1. The whole

Take a picture of the whole Design with `read_design` and `show: "picture"`. At that size you see what a person sees
first.

- Is everything there that they asked for?
- Does it look like this subject, or would it fit any other with the words swapped? Would someone remember it?
- What do you see first on each Screen, and is that what the Screen is for?
- Do the Screens belong together, and does the same part look the same everywhere?
- Is any part empty that you didn't mean to leave empty?
- With references: is a name, logo, photo or example figure of the other product left in it?

## 2. Each Screen, close

Take a picture of each Screen, and of each section of a long one, so that the smallest text is readable. Read every
word in the picture.

| You see | It means | Do |
|---|---|---|
| Text you have to search for or can't read | Too little size, or a contrast with what is behind it below 4.5 to 1 (3 to 1 from 24 pixels up); you can work it out from the two colours | More of either, or a layer between a picture and its letters |
| Edges that nearly line up | Parts placed by eye | Put them in one column or grid with one `gap` and one `padding` |
| A sentence that could stand on any site, or words such as "seamless", "elevate", "unlock" | Filler | Write the fact: a name, a number, a time, a price |
| A headline that breaks at other places than you wrote, or a line that wraps by one word | The box is narrower than the words | A smaller size or a wider box, until the lines are the ones you meant |
| Two parts that touch, or a gap much smaller than the others in its frame | The frame is full, and `space-between` has nothing left to share | Make the largest part smaller, or take a part out |
| Letters across the face or the main thing of a photo | The picture and the words want the same place | Move the picture with `objectPosition` or `backgroundPosition`, or set the words beside it |
| A total that isn't the sum of what is listed, or one fact with two values on two Screens | Content written Screen by Screen | Decide the value once and change every place |
| Text that ends in "…" or is cut, a word broken in two, one word alone on a last line | Too little room | Fewer words first, then more width or a smaller size |
| A grey box, a broken or stretched picture, an icon that means nothing here | A missing or wrong image | Put in the real picture with `objectFit: "cover"`, or leave the part out |
| A screenshot, logo, chart or map without its edges | `cover` cuts them off | `contain` |
| A cursor in a field on a phone, and no keyboard | The keyboard covers the lower 336 of 844 | Draw it, with what the person needs next above it |
| A wrong letter shape or a box among the letters, accents that sit off | The font lacks these letters | Take a font that has them, for the whole text |

## 3. Warnings and sizes

Deal with every warning of a block before the next block. A warning names a node and how far it is off: give the text
more room or fewer words, let the frame grow, or cut on purpose with `overflow: "hidden"`. Then `read_design` with
`show: "sizes"` gives the warnings of the whole Design at once, and the place and size of every node. Use it for what
a picture can't settle: whether two edges are the same, whether something is 44 high, what exactly sticks out.

If you can't see pictures, go by the sizes and warnings alone, and say so in your last message.

## Then

Fix everything you found in as few blocks as you can. A fix can only break the Screens it touched, so look at those
again, and once at the whole before you say it is done. In your last message say what you drew and what you decided for
them, without the list of what you fixed.
