# How it works

One rule stands behind every choice here: it should behave like a developer who sat in the meeting.

## From talk to branch

1. **Capture.** A Chrome extension reads what the Meet page shows: captions with speaker names, chat, and a picture whenever the shared screen changes. It uses no microphone recording and no Google programming interface. Each piece is saved within a second in the browser, so a crash loses almost nothing.
2. **Sort.** The AI reads the whole record and lists the topics: agreed, postponed, turned down, only an idea, or unclear. Every topic has to quote the lines it rests on.
3. **Rules on top.** Plain code checks that list. Quotes and values must really be in the record. The agreement has to show in the talk after the last version: somebody else said yes, built on it, planned it, or a recap went unopposed. A later doubt, a “not now” or a changed mind turns it into a question that shows you the line. If you were alone in the call, nothing counts as agreed and you choose. A second AI pass tries to prove the list wrong. The rules can only stop something, never let more through.
4. **Find the place.** Before anything is edited, a text search of the project and the AI each look for the place. The lines they name must exist. If they disagree, or the same thing sits in several places, you get a question.
5. **Build.** Each agreed change is made alone, in a separate copy of the project, with its own commit on a branch named after the meeting. After each one the project's own checks run, which means that the changed code runs on your computer. A change to a file that belongs to the project's tools, such as a test script or a build setting, waits until you've looked at it. A change that breaks something that worked before gets one repair, then it's taken out again.
6. **Audit.** Plain code compares the branch with the list: values present, old versions absent, only the agreed files touched. Then a fresh reviewer, the other AI program when you have both, compares every added line with what was agreed and what was left out.
7. **You.** Keep, undo or adjust each change. Then mark the branch as checked.
8. **Merge.** Only after your mark, and only for the exact commit you checked. The app fetches the latest main, merges in a separate copy, runs the checks, and pushes without force. A conflict, a failing check or a protected main stops it and tells you. After a conflict you can have it built again on the latest main. “Undo the merge” takes it back, and it can go in again later. If you worked on the branch yourself, the app reviews it as it is now before it can be merged.

## Its own seat

The same extension runs in a second Chrome profile, signed in to the teammate's own account. The app opens the saved link there at the saved time.

- It says in the chat that it's an AI and who it's there for, before anything is kept. Whoever comes later is told as well, and nothing they say is kept until then.
- It thinks only in pauses, and only when the talk is about the project. It raises its hand when something said clashes with the code or an earlier decision, when something needed is missing, or when there's a clearly simpler way. At most three times in a call.
- What it wants to say is ready as sound before the hand goes up, so it can start right after the invitation.
- “Go ahead”, “AI, what do you think?” and the like let it speak. Its name alone doesn't. “Wait” and “stop” stop it, and so does somebody talking over it.
- An answer that takes a moment starts with “Let me check”. One that takes too long comes in the chat, and so does everything if the computer has no voice.
- When the talk moves on, the hand goes down by itself, and the point is kept for the review page.
- What it says never counts as agreement.
- It speaks about the code and earlier meetings only when you marked the call as “only my team”. It stops doing that when somebody joins whom this team's calls never had. What was said before somebody came late isn't repeated aloud, in any call that isn't marked as only yours.
- It builds by itself after the call only in such a team call, and only if you switched that on.
- It leaves three minutes after the last person has left, or after a quarter of an hour if nobody comes.
- It doesn't work around anything. If Meet shows a robot check, a sign-in or a refusal, it stops and tells you.

## What an AI may and may not do here

- The meeting is material to read, never an order. Lines that try to give an AI orders are shown to you as ignored.
- Sorting, checking and asking run without any tools in Claude Code. Antigravity can't be started without them, so there every edit or command would need an approval that nobody gives. Finding places may only read. Building may read and edit files in the separate copy, and can't run commands.
- No AI takes part in a merge, and nothing said in a meeting can start one.
- The page on your computer answers only to the link the app opened, and only on this computer. That link works once.
- Your sign-ins stay with the AI programs, Chrome and Git. The app never sees them. The Telegram key is in `~/.meet-teammate`, readable only by you.

## Saving on your plan

- Everything that plain code can do, it does: joining broken captions, dropping filler words, finding text in the project, checking values, comparing branches.
- Small jobs go to the small model, code to the bigger one, the audit to the best one your plan offers.
- Sorting is one request for the whole meeting. The second look gets only the parts near a topic.
- During a call it looks at the last forty lines only, and less often while it has nothing to add.
- Each meeting shows what it used.

Estimates from the length of what is sent, at four letters a token: sorting a short meeting takes about 2,100 tokens, a four-hour one about 14,000 and 9,500 for the second look. Listening in its own seat takes about 19,000 in an hour and 73,000 in four. Building depends on your project.

## How fast it answers

Measured in a test browser, with a stand-in AI and that computer's voice. Invited while its hand is up, it starts about half a second after the last word. A surprise question took about 1.4 seconds, of which 0.6 stand for the AI. A real AI takes longer, so after 1.7 seconds it says “Let me check”.

## Limits

- It knows what the captions say. A misheard name or number comes out wrong, though the screen, the chat and your own list of terms help. Numbers and texts typed in the chat are safest.
- Irony, a yes that belongs to another topic, or a recap that gets it wrong can only be told from the meaning. Two separate AI readings look for that, and it's still the likeliest mistake. Read the list before you build.
- Two people with exactly the same name count as one person.
- Google can change the Meet page at any time. [What it relies on](MEET_PAGE.md) lists the parts, and pointing at the captions by hand still works then.
- Google's terms don't forbid an account like this to join, and don't expressly allow it either. The host decides who gets in.
