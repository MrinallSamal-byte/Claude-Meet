# Your first call

Try it on a call with a friend first. Ten minutes are enough.

## The silent way

1. Start the app and go through its two steps.
2. Open a Google Meet call in Chrome. A small panel appears at the bottom left.
3. Press **Tell everyone and start**. A notice goes into the chat, and the captions switch on.
4. Set the caption language to the language you speak. In Meet: Settings, Captions.
5. Talk about two or three small changes to a project of yours. Change your mind on one. Leave one for later.
6. Press **Stop**, open the app, and press **Sort the decisions**.

Check that the late change of mind won, and that the postponed one is under “Left out”.

Anyone in the call can type “pause notes” in the chat. It then stops.

## From the list to your code

1. Answer the questions at the top of the page, if there are any.
2. Paste the full path of your project's folder, for example `/Users/you/projects/shop`. It has to be a Git project.
3. Press **Find the places**. Nothing is edited yet. Look whether each change points at the right spot.
4. Press **Build**. The changes are made on a branch of their own, one by one. Your own folder isn't touched.
5. Look at each change. **Undo** takes one out, **Adjust** asks for something different.
6. Press **I've checked these changes**, then **Merge**. **Undo the merge** takes it all back.

## With Telegram

1. In Telegram, open @BotFather, send `/newbot`, and choose a name.
2. In the app: Settings, **Telegram**. Paste the key, then send the six digits to your bot.
3. Send “help” to your bot to see what it understands.

“merge it” works once you've pressed **I've checked these changes** on the computer.

## With its own seat

In the app, open Settings, **Joining calls by itself**, and follow the three steps. Three things to know:

- The teammate's Google account needs a name that ends with “(AI)”, for example “Nova (AI)”. Without it, the app doesn't stay in a call.
- In the teammate's Chrome, open any Meet link once and allow the microphone. Then press the icon left of the address, Site settings, and set **Sound** to Allow.
- Invite the teammate's address in the calendar event. Then it usually gets in without waiting. If not, somebody has to let it in.

Then press **Join now** and talk. When its hand goes up, say “OK Nova, go ahead”.

This computer has to be on and awake at the time of the call, with the app open. Close the lid and it can't join.

## When something is off

- **“The app is closed”.** The small window it runs in was closed. Start it again, and the page goes on by itself.
- **No panel in Meet.** Reload the Meet tab. Chrome loads the helper only into tabs opened after it was added.
- **“Captions are off”.** Switch them on in Meet. If they're showing, press “I can see captions. Let me click them” and click one.
- **It isn't let in.** Google puts guests that it thinks are robots on a separate list, and the host has to look there. The calendar invitation avoids that.
- **Anything else.** Open a terminal in the app's folder and type `node app/bin/teammate.mjs doctor`. It says what's ready on this computer and what isn't. `node app/bin/teammate.mjs voice` plays the voice, and `voice natural` downloads a more natural English one, about 400 MB.
