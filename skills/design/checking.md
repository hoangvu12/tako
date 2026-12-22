# Checking the work

You are done when one full pass over every Screen finds nothing to fix. A pass has three looks.

## 1. The whole

Take a picture of the whole Design with `read_design` and `show: "picture"`. At that size you see what a person sees
first.

- Does your eye land on the most important thing of each Screen? If two things fight or nothing leads, make one
  larger or the others quieter.
- Do the Screens belong together: the same colours, fonts, edges, and the same part looking the same everywhere?
- Is any Screen emptier, fuller or greyer than the others? Is a lower half empty?
- Does it look like this subject, or would it fit any other with the words swapped?

## 2. Each Screen, close

Take a picture of each Screen, and of each section of a long one, so that the smallest text is readable. Read every
word in the picture.

| You see | It means | Do |
|---|---|---|
| Everything stands in the middle | No layout was chosen | Start text at the left edge, split the width unevenly, let one thing be large |
| The same card three or more times in a row, section after section | A habit, not a choice | Hold the content another way: rows with lines, one large and two small, a picture beside text |
| A violet or blue gradient behind white letters, glow, glass on everything | The look fits no subject | Take the colours from the subject: its food, its place, its material, its brand |
| Small grey text on white, or text on a picture you have to search for | Too little contrast or size | Darker and larger: body text near the ink colour; a dark layer under letters on a picture |
| Many sizes and weights close to each other | No steps | Keep four or five sizes, each at least 1.25 times the next |
| Space inside a group as large as the space between groups | Nothing is grouped | Halve the space inside, double it between |
| Edges that nearly line up | Parts placed by eye | Put them in one column or grid with one `gap` and one `padding` |
| A sentence that could stand on any site, or words such as "seamless", "elevate", "unlock" | Filler | Write the fact: a name, a number, a time, a price |
| A headline that breaks at other places than you wrote, or a line that wraps by one word | The box is narrower than the words | A smaller size or a wider box, until the lines are the ones you meant |
| Two parts that touch, or a gap much smaller than the others in its frame | The frame is full, and `space-between` has nothing left to share | Make the largest part smaller, or take a part out |
| Letters across the face or the main thing of a photo | The picture and the words want the same place | Move the picture with `objectPosition` or `backgroundPosition`, or set the words beside it |
| A total that isn't the sum of what is listed, or one fact with two values on two Screens | Content written Screen by Screen | Decide the value once and change every place |
| Text that ends in "…" or is cut, a word broken in two, one word alone on a last line | Too little room | Fewer words first, then more width or a smaller size |
| A grey box, a broken or stretched picture, an icon that means nothing here | A missing or wrong image | Put in the real picture with `objectFit: "cover"`, or leave the part out |
| A wrong letter shape or a box among the letters, accents that sit off | The font lacks these letters | Take a font that has them, for the whole text |

## 3. Warnings and sizes

Deal with every warning of a block before the next block. A warning names a node and how far it is off: give the text
more room or fewer words, let the frame grow, or cut on purpose with `overflow: "hidden"`. Then `read_design` with
`show: "sizes"` gives the warnings of the whole Design at once, and the place and size of every node. Use it for what
a picture can't settle: whether two edges are the same, whether something is 44 high, what exactly sticks out.

If you can't see pictures, go by the sizes and warnings alone, and say so in your last message.

## Then

Fix everything you found in as few blocks as you can, and start the pass again from the whole. In your last message
say what you drew and what you decided for them, without the list of what you fixed.
