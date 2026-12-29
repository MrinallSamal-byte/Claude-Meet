# What was tested, and what wasn't

## Not yet, and only you can

These need a real account, a real call or another computer. Try them in this order.

1. **A real Google Meet call.** Everything about Meet was tested in a page built to look and behave like it. Google changes the real one now and then.
2. **Claude Code or Antigravity, signed in on your plan.** How the app starts them follows their makers' documentation.
3. **The teammate's own seat**, with its Google account, in a call with a friend.
4. **Telegram** with your own bot.
5. **A Mac or a Windows PC.** All tests ran on Linux.
6. **The more natural voice.** Its download wasn't reachable from the test computer.

## With an AI that hadn't seen the answers

33 short meetings hold 39 topics: changed minds, late objections, jokes, Hindi and Hinglish, misheard numbers, orders to the AI hidden in the chat. A Claude model got 38 right, asked about one it could have built, and built nothing wrong.

This is one run on short, invented meetings. Expect more questions, and now and then a mistake, in a long real call.

## With stand-ins, by itself

The AI, Meet and Telegram are stand-ins here. Git, the projects, their tests, the merging and the app are real.

| Part | What is played through |
| --- | --- |
| Capture | Rewritten and lost captions, reloads, dropped lines, people who come late, “pause notes”, a four-hour call |
| Sorting | 39 more hard meetings, and a reader that claims everything was agreed |
| Finding the place | 29 requests in two small sites: 28 right, 1 asked, 0 wrong |
| Building | Broken tests, planted extras, a limit in the middle, answers given later |
| Merging | Conflicts, protected branches, lost connections, merged, undone and merged again |
| In the call | Who is spoken to, in more than 450 sentences in English and Hindi. It spoke when it shouldn't in 9 of 526 plays, and missed an invitation in 4 of 321 |
| Telegram | Times and days in many wordings, late and forwarded messages, strangers, a revoked key |

For developers: `npm test` runs these, and `test/*.electron.js` open the real extension and pages in a browser and press the buttons. `node app/bin/teammate.mjs score` repeats the 33 meetings on your own plan.
