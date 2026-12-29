# Meet Teammate

A developer who joins your Google Meet, understands what the team decides, and makes exactly those changes in your code, on a separate branch, for you to check.

- It listens to the captions, the chat and the shared screen, after telling everyone.
- It builds only what the team agreed on. Anything postponed, turned down or unclear stays untouched, and doubts come to you as one short question.
- A second AI checks the result against what was said. You see each change with its place, its reason, and a picture before and after.
- Nothing reaches your main branch until you say so.

It works with your own Claude Pro or Google AI Pro plan, through the makers' own programs. There are no other AI costs.

## Start

You need [Node.js](https://nodejs.org) 20 or newer, [Git](https://git-scm.com/downloads), Chrome, and one of [Claude Code](https://code.claude.com/docs/en/setup) or [Antigravity CLI](https://antigravity.google/docs/cli), signed in.

1. Download this project and unpack it. Put the folder where it can stay, because Chrome uses a part of it.
2. Open `start.command` on a Mac, `start.bat` on Windows, or `./start.sh` on Linux.
3. Follow the two steps on the page that opens. Leave the small window open while you use the app.

The first time, your computer may refuse a file it got from the internet. On a Mac, open System Settings, Privacy & Security, and press **Open Anyway**. On Windows, press **More info**, then **Run anyway**.

To look around first, press **look at a sample** on that page. It needs no sign-in and sends nothing.

## In a call

Press **Tell everyone and start** in the small panel at the bottom left. Press **Stop** when you're done. The meeting is then saved as a file, and shows up on the page that you opened in step 2.

## Two things you can switch on later

Both are in Settings, and both are off until you want them.

- **Joining calls by itself.** With its own Google account it takes its own seat, raises its hand when it has something useful, and speaks only when somebody asks it to. Its name always ends with “(AI)”.
- **Telegram.** Tell your own bot “join standup at 5 PM”, “leave”, or, once you’ve checked the changes, “merge it”.

For both, this computer has to be on and awake, with the app open.

[Your first call](docs/FIRST_CALL.md) goes through all of it step by step.

## What leaves your computer

| What | Where it goes |
| --- | --- |
| The words and screen pictures of a meeting, and the parts of your code that are needed | To Claude or Google, under your own account, when you sort, build or ask something. In a call that it joins itself, also the latest lines while it listens |
| Short status lines such as “Standup is ready to review” | To Telegram, only if you switched it on |
| Your branch, only when you merge it or open a request | To the online copy your project already has, with your own Git sign-in |
| Everything else | Nowhere |

The more natural voice is a download from npm and Hugging Face, and only if you ask for it.

## Updating

Close the app and replace the folder with the new one, in the same place. Then open `chrome://extensions` and press the round arrow on the Meet Teammate card. Your meetings and settings stay, because they are kept outside the folder.

More about [how it works](docs/DESIGN.md) and [what was tested, and what wasn't](docs/TESTING.md).
