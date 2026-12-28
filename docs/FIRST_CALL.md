# Your first call

Try it on a call with a friend first. Ten minutes are enough.

## The silent way

1. Start the app and go through its two steps.
2. Open a Google Meet call in Chrome. A small panel appears at the bottom left.
3. Press **Tell everyone and start**. A notice goes into the chat, and the captions switch on.
4. Set the caption language to the language you speak. In Meet: Settings, Captions.
5. Talk about two or three small changes to a project of yours. Change your mind on one. Leave one for later.
6. Press **Stop**, open the app, and press **Sort the decisions**.

Check that the late change of mind won, that the postponed one is under “Left out”, and that the places it names are right before you let it build.

Anyone in the call can type “pause notes” in the chat. It then stops.

## With its own seat

1. In Chrome, open the profile menu and add a profile. Sign in with the teammate's own Google account.
2. Give that account a name that ends with “(AI)”, for example “Nova (AI)”. Without it, the app doesn't stay in a call.
3. Add the Chrome helper in that profile too. It's the same folder as in your own.
4. In the app: Settings, **Joining calls by itself**. Follow the three steps.
5. In the teammate's profile, open any Meet link once and allow the microphone. Then press the icon left of the address, Site settings, and set **Sound** to Allow.
6. Invite the teammate's address in the calendar event. Then it usually gets in without waiting. If not, somebody has to let it in.
7. Add the meeting, press **Join now**, and talk. When its hand goes up, say “OK Nova, go ahead”.

This computer has to be on and awake at the time of the call, with the app open. Close the lid and it can't join.

The voice is your computer's own. `node app/bin/teammate.mjs voice` plays it. `node app/bin/teammate.mjs voice natural` downloads a more natural English one, about 400 MB.

## With Telegram

1. In Telegram, open @BotFather, send `/newbot`, and choose a name.
2. In the app: Settings, **Telegram**. Paste the key, then send the six digits to your bot.
3. Send “help” to your bot to see what it understands.

## When something is off

- **“The app is closed”.** The small window it runs in was closed. Start it again, and the page goes on by itself.
- **No panel in Meet.** Reload the Meet tab. Chrome loads the helper only into tabs opened after it was added.
- **“Captions are off”.** Switch them on in Meet. If they're showing, press “I can see captions. Let me click them” and click one.
- **It isn't let in.** Google puts guests that it thinks are robots on a separate list, and the host has to look there. The calendar invitation avoids that.
- **`node app/bin/teammate.mjs doctor`** says what's ready on this computer and what isn't.
