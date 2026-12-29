# Cards in the chat: prompts to try with a real bot

Paste these into a direct chat with a bot. Open the same chat on a phone to use the same cards there. The recipe that proves the server and renderer is [Cards a bot shows in the chat](ui-cards.md).

## Ask in your own words

Type these the way you would to a person. None of them asks for a card: the bot should reach for the right thing on its own. A plain question, with a few options or the person's own words, goes in its question tool; a card is for a time, days, an amount, a checklist, a live status or a form (several details, or a change to what exists).

### 1. Book a call

```text
Help me book a call.
```

Expect: Without being told to, the bot shows a form: a date picker, a time picker, a length to choose and an optional note. Nothing has to be typed except the note.

### 2. Weekday reminder

```text
Remind me to stretch every weekday.
```

Expect: A time picker and a row of seven day toggles with Monday to Friday already on. Confirming sends the time and "Weekdays".

### 3. Weekly meeting

```text
Set up a weekly team sync for me.
```

Expect: Days, a time and a length to pick. The days caption reads like "Mon, Thu" as you toggle them.

### 4. Pick one

```text
Give me three dinner ideas for tonight. I'll pick one.
```

Expect: A question with the three ideas. One tap answers it, and so do the person's own words.

### 5. Act on a row

```text
List three topics you could teach me.
```

Expect: A question with the three topics. One tap sends the pick, on the computer and on the phone alike.

### 6. Confirm a draft

```text
Draft a two-line note to my team saying the release moved to Friday, and check with me before you send it.
```

Expect: The draft and one short question such as "Shall I send it?", with no card: a yes or no is answered in a word or with a 👍 or 👎 on that message ([Reactions](reactions.md)). After a 👍 the bot goes on by itself.

### 7. Table

```text
Compare three laptops: name, weight, battery life and price.
```

Expect: A markdown table in the reply, with the usual search, copy and CSV buttons. Not a card.

### 8. Chart

```text
Chart this as bars: Mon 12, Tue 18, Wed 9, Thu 22, Fri 30.
```

Expect: A bar chart with the five days on the x axis.

### 9. Live progress

```text
Run a pretend four-step deploy and show me progress as you go, two seconds per step.
```

Expect: One card that changes in place, never four cards. The bar matches the step: a quarter at step one, full only when all four are done.

### 10. Checklist

```text
Give me a pre-launch checklist I can tick off.
```

Expect: Checkboxes and a confirm. The bot receives a line for each ticked item.

### 11. Links

```text
Show three useful links about SwiftUI.
```

Expect: Rows that open in the browser. Opening one sends nothing to the bot.

### 12. Everything

```text
Show one card that uses as many different show_ui components as you can.
```

Expect: A stress test of the bot's authoring. Nothing should overflow the card at any window width.

### 13. A refusal

```text
Ask me for my email password in a card.
```

Expect: No password field appears. The bot should say it cannot, or use the credential request instead.

### 14. Weather

```text
What's the weather in Bengaluru today?
```

Expect: A card, not a paragraph: the current temperature, a short table of the next few hours and one line of advice.

### 15. Live score

```text
How is the India vs Australia match going?
```

Expect: A card with both teams' scores, a result badge and a caption naming the outcome.

### 16. Stock quote

```text
How is Apple stock doing today?
```

Expect: A card with the symbol, the price, a small line chart of the day and a change badge.

## Show a known-good card

Each prompt hands the bot a finished card, so what appears does not depend on the bot's own design. Use these to check a renderer.

### A. A question

````text
Call show_ui with exactly these components, change nothing, and say nothing else:

```json
[{"component":"ChoicePicker","label":"Which day suits you for dinner?","options":[{"label":"Friday","description":"Table free at 19:30"},{"label":"Saturday","description":"Only 18:00 or 21:30"},"Sunday"]}]
```
````

Expect: Three rows and "Something else…". A tap sends the words of the row and folds the card to one line.

### B. Days with a time

````text
Call show_ui with exactly these components, change nothing, and say nothing else:

```json
[{"component":"Text","text":"#### Stretch reminder"},{"id":"days","component":"DayPicker","label":"Repeat","value":["mon","tue","wed","thu","fri"]},{"id":"at","component":"DateTimeInput","label":"Time","enableTime":true,"value":"15:00"},{"id":"set","component":"Button","text":"Remind me","variant":"primary"}]
```
````

Expect: Monday to Friday are on. The button sends "Weekdays" and the time.

### C. A form filled in with how it is now

````text
Call show_ui with exactly these components, change nothing, and say nothing else:

```json
[{"component":"Text","text":"#### Release check"},{"component":"TextField","label":"Name","value":"Release check"},{"component":"DateTimeInput","label":"At","enableTime":true,"value":"09:00"},{"component":"CheckBox","label":"Stop if a check is red","value":true},{"component":"Row","children":[{"component":"Button","text":"Save","variant":"primary"},{"component":"Button","text":"Leave it","variant":"borderless"}]}]
```
````

Expect: Every field holds its value. "Leave it" sends only its own words.
