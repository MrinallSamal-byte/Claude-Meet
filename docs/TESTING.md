# What was tested, and what wasn't

## Not yet, and only you can

These need a real account, a real call or another computer. Try them in this order.

1. **A real Google Meet call.** Everything about Meet was tested in a page built to look and behave like it. Google changes the real one now and then.
2. **Claude Code or Antigravity, signed in on your plan.** How the app starts them follows their makers' documentation. `node app/bin/teammate.mjs score` sorts 33 short meetings with known answers on your own plan and prints how many it got right.
3. **The teammate's own seat**, with its Google account, in a call with a friend.
4. **Telegram** with your own bot.
5. **A Mac or a Windows PC.** All tests ran on Linux. The start files and voices for the other two are written but were never run there.
6. **The more natural voice.** Its download wasn't reachable from the test computer.

## With an AI that hadn't seen the answers

The 33 short meetings hold 39 topics: changed minds, late objections, jokes, sarcasm, Hindi and Hinglish, numbers misheard by the captions, orders to the AI hidden in the chat. A Claude model answered the app's own questions without knowing the expected result. It got 38 right, asked about one it could have built, and built nothing wrong. Its answers are kept in `test/answers.json`, and the test repeats them against the rules.

This is one run on short, invented meetings. Expect more questions, and now and then a mistake, in a long real call.

## With stand-ins, by itself

`npm test` runs these. Git, the projects, their tests, the merging and the app's own server are real there. The AI, Meet and Telegram are stand-ins.

| Part | What is played through |
| --- | --- |
| Capture | Captions that are rewritten, merged or lost, reloads, dropped lines, two windows, leaving a person out, “pause notes” in several wordings, a four-hour call |
| Sorting | 39 more hard meetings, read once by a careful reader and once by one that claims everything was agreed. Late changes of mind in 21 wordings, friendly mentions in 15 |
| Finding the place | 29 requests in two small sites built in different ways: 28 right, 1 asked, 0 wrong |
| Building | Broken tests, tests that fail now and then, planted extras, files that run as tools, projects in several parts, a limit in the middle, answers given later |
| Merging | Conflicts, protected branches, lost connections, somebody pushing at the same moment, undone and merged again, unsaved work, a rebase in progress |
| In the call | When it raises its hand, speaks, waits and stops, in English and Hindi. Who is being spoken to, in more than 130 sentences |
| Telegram | Times and days in many wordings, late and forwarded messages, strangers, a lost connection, a revoked key |

`test/*.electron.js` open the real extension and the real pages in a browser and press the buttons.

## How fast it answers

Measured in the browser tests, with a stand-in AI and this computer's voice.

- Invited while its hand is up: about half a second from the last word to the first sound.
- A surprise question: about 1.4 seconds, of which 0.6 stand for the AI. A real AI takes longer. After 1.7 seconds without an answer it says “Let me check”.

## How much of the plan it uses

Estimates from the length of what is sent, at four letters a token.

- Sorting a short meeting: about 2,100 tokens. A four-hour one: about 14,000, and 9,500 for the second look.
- Listening in its own seat: about 19,000 tokens in an hour and 73,000 in four.
- Building depends on your project. Each meeting shows what it used.
