# Shared parts and named values

What comes back in many places can be kept once in the Design: a colour or a size as a named value, a button or a bar as
a Shared part. A change there shows in every place, on every Screen. Constants and functions are gone when their block
ends. These stay, so a later block, a thread that helps and a copy of the Design have them too. A Design can do without
either.

## Named values

```js
SetVariables({ "--accent": "#e4572e", "--ink": "#1c1b19", "--line": "1px solid #e5e7eb", "--space": 12 });
```

A name starts with `--`. A property uses it as `"var(--accent)"`, also as a piece of its value, such as
`padding: "var(--space) 24px"`, and one named value can use another. The value has to fit wherever it is used. Only
`src`, `icon`, `d`, `viewBox` and the name in `url()` take none.

Set a name again to change it everywhere. `null` removes one that nothing uses. `Get("variables")` returns them all.

## Shared parts

Define one by inserting it in `"parts"`. It needs a name of its own. It lies nowhere on the Canvas.

```js
Insert("parts", {
  type: "frame", name: "Button", alignItems: "center", justifyContent: "center", gap: 8,
  padding: "var(--space) 20px", background: "var(--accent)", borderRadius: 12,
  children: [
    { type: "icon", name: "Icon", icon: "lucide:plus", width: 18, height: 18, color: "#ffffff" },
    { type: "text", name: "Label", text: "Add", fontWeight: 600, color: "#ffffff" },
  ],
});
```

A placement goes wherever a node goes, any number of times, with what is different there:

```js
Insert("canvas", {
  type: "frame", name: "Cart", width: 390, height: 844, flexDirection: "column", alignItems: "flex-start", gap: 12,
  padding: 24, background: "#ffffff",
  children: [
    { type: "part", part: "Button" },
    { type: "part", part: "Button", name: "Pay", width: "100%", changes: { Label: { text: "Pay 49 euros" }, Icon: { icon: "lucide:check" } } },
    { type: "part", part: "Button", background: "#ffffff", border: "var(--line)", changes: { Icon: { display: "none" }, Label: { text: "Cancel", color: "var(--ink)" } } },
  ],
});
```

- Properties on the placement itself, such as `width` and `background`, go on the outermost node of the part.
- `changes` says what looks different inside, by the name of the node in the part, or by its id when two share a name.
  `display: "none"` leaves a node out.
- What a placement says itself stays when the part changes. Everything else follows the part.
- A part can hold placements of other parts, never of itself.

## Changing them

```js
SetVariables({ "--accent": "#15803d" });
const button = Get("parts").find((part) => part.name === "Button");
Update(button.id, { borderRadius: 24 });
const pay = Get().find((screen) => screen.name === "Cart").children.find((node) => node.name === "Pay");
Update(pay.id, { changes: { Label: { text: "Pay 52 euros" }, Icon: null } });
```

- An update of the part's nodes changes every placement. An update of a placement changes that one: `changes` adds to
  what it had, and `null` makes a property, or a whole node in it, follow the part again.
- The person can't see that a part is shared. After a change, say whether it changed in one place or everywhere.
- `Get` returns a placement with its part's name and what is different there. `Get("parts")` has what is inside.
- A node inside a placement has an id made of two: `b3-a6` is the part's `a6` in the placement `b3`. You see such ids in
  sizes and warnings. `Get`, `Update` and `TakeScreenshot` take them, and `Update("b3-a6", ...)` changes that placement
  only.
- `Insert`, `Move` and `Delete` work on the nodes of the part, for all its placements at once. A part goes away with
  `Delete` once nothing places it.
