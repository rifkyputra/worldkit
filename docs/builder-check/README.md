# Builder check

A short test with five people who have never built in WorldKit. It answers one question from the [creator tools PRD](/docs/design/2026-12-26-creator-tools-prd.md): do app groups and setup warnings help a first-time builder enough to justify the larger changes that follow?

**Target:** at least four of five finish within five minutes each, without help and without touching JavaScript.

## Before the first round

- Use a computer with a mouse and a current desktop browser. Trackpads work, but use the same setup for everyone.
- Print the one-page guide or open it on a second screen: [English](guide.en.md) or [Bahasa Indonesia](guide.id.md).
- Pick people who have not built in WorldKit or Hyperfy before. Playing games is fine.
- Run `npm install` and `npm run build` once.
- Do the task yourself once, so you know what finished looks like.

## Each round

1. Run `npm run builder-check`. It starts a fresh world with one switch and two linked lamps, and prints the address. Set `PORT` if 3000 is taken.
2. Open the address in a new private window and wait until the lamps are visible.
3. Give the person the guide and read this aloud:

   > There are two lamps and a switch in this world. The lamps have a warning. Clear the warning, connect both lamps to the switch, and turn them on. The guide shows how. I can't help while the clock runs. Please say out loud what you are thinking.

4. Start the clock when you finish reading. Time spent on the guide counts.
5. Stop the clock when both lamps are lit. The round also ends at five minutes, or when you have to help.
6. Press Ctrl+C in the terminal. This deletes the world, so the next person starts fresh.

A round passes when the warning is gone, both lamps were lit by the switch, the time is five minutes or less, you gave no help, and the person did not open the script editor. If the page breaks for a reason that has nothing to do with the task, note it and repeat the round with someone new.

## When the builder is somewhere else

The world runs on your computer and the builder opens it through a temporary public link. This needs [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) on your computer, but no account.

1. Start a video call and ask the builder to share their screen. Send them the guide.
2. Run `npm run builder-check -- --share`. It prints a link and a code. Both are new every round.
3. Send the builder the link. When the lamps are visible, ask them to press **Enter**, send `/admin` followed by the code, and press **Esc** to close the chat. They should see "Admin granted!".
4. Read the task aloud and carry on from step 4 above.

Anyone with the link can visit, but only someone with the code can build. Builders can run scripts on your computer's server, and those scripts can reach your network, so give the code only to the person taking the test. Press Ctrl+C as soon as the round ends. That closes the link too.

## Results

Write down the first thing that stopped the person, even if they finished. Use B1 to B5, not names.

| Builder | Finished | Time | First blocker | Help given |
| --- | --- | --- | --- | --- |
| B1 | | | | |
| B2 | | | | |
| B3 | | | | |
| B4 | | | | |
| B5 | | | | |

- **Four or five pass:** start the groundwork in the PRD.
- **Three or fewer pass:** fix the most frequent first blocker, then repeat with five new people.
