# PAPILLON

**From intention to execution. Don't just plan it. Do it.**

Say what is weighing on you, or photograph it. PAPILLON picks one action, prepares it, and finishes it once you approve. You get a receipt that shows what was done and how it was checked.

![PAPILLON](src/app/opengraph-image.png)

Built for the Stop Procrastinating track of the Sarvam Year-End Hackathon 2026.

Try it: https://papillon-kappa.vercel.app. Judges can start with [one page made for them](docs/JUDGES.md).

| Your first move, ready to approve | The receipt, after the result was read back |
| --- | --- |
| ![A calendar page with the prepared block](docs/screens/first-move.jpg) | ![An action receipt with five checks](docs/screens/receipt.jpg) |
| **A reply that asks only for what it cannot know** | **A focus sprint for work only you can do** |
| ![A letter with three blanks to fill in](docs/screens/reply.jpg) | ![A five-minute sprint with its first steps](docs/screens/sprint.jpg) |

These screens come from the guided demo: a scripted plan, real actions.

## How it works

1. You talk for up to 28 seconds, type, or add a photo, a screenshot or a short PDF: a bill, a letter, an exam notice.
2. The tasks appear while the model writes them. Fixed rules rank them in front of you.
3. **FIRST MOVE**: you see one action, not fifteen, and you see the result itself: the page of your diary, the letter, the document. Edit it where it stands. The others wait.
4. You tap to approve, or answer aloud: "yes, do it", "not this one", "make it 6 pm". Any doubt runs nothing.
5. PAPILLON executes it, then reads the result back and compares it with your approval.
6. **Action Receipt**: your words, the action, the checks and the next move. Each receipt draws its own butterfly from the result's SHA-256.

## What it can finish

- **Reserve the time**: a calendar block with an agenda, as an `.ics` file
- **Write the reply**: the full text, for you to send
- **Write the document**: a preparation sheet, an outline, a checklist
- **Stay with you**: a focus sprint for work only you can do. The server times it, and you say what you got done
- **Save a task**: when nothing else moves it forward

In voice mode the next move is presented by itself. It still needs its own yes.

A calendar block is a promise, so PAPILLON is there when its time comes. The entry in your calendar leads back to it, and it opens on that work: one tap starts the sprint, with the agenda you approved. A tab that stayed open rings and changes by itself. The receipt of the sprint closes the block.

Nothing prepared is lost. Unfinished moves wait on the home page. If the time of a block has passed, PAPILLON asks whether it happened. If it did not, the same block comes back on a new day.

Finished work opens in your own apps with everything filled in: Google Calendar, Gmail, WhatsApp, any email or calendar app, or a PDF. PAPILLON never sends messages and never touches your accounts. You press send.

## Sarvam products

| Product | Role |
| --- | --- |
| Saaras v4 | Turns your voice into text |
| Document AI (Sarvam Vision) | Reads the photo or PDF |
| Sarvam 105B | Breaks it into tasks, prepares each action and applies spoken changes |
| Sarvam Prism | Decides whether your spoken answer was a clear yes, with a probability |
| Bulbul v4 Flash | Reads the move and the receipt aloud |
| Mayura | Translates a spoken answer given in an Indian language, so that a yes is checked in both languages. Also translates a subject line that came back in English |

## Languages

English, Hindi, Bengali, Marathi, Telugu and Tamil. The choice covers what PAPILLON hears, writes and says. Buttons and labels stay in English.

Each language passed the whole journey on 27 December with real Sarvam calls, on a preview of this version: 10 steps of 10, one run each, with a synthetic voice. Telugu is the least proven, because its last run changed a time and not a letter. No real speaker has tried them, and no native speaker has read the fixed sentences yet.

## Run it

Needs Node.js 22.13 or later and a [Sarvam API key](https://indus.sarvam.ai/key-management).

```bash
npm install
cp .env.example .env.local   # then set SARVAM_API_KEY
npm run check:sarvam         # calls each Sarvam API once
npm run dev                  # http://localhost:3000
```

The sample bill on the home page is invented, for trying the photo reading without using your own papers.

Without a key, the guided demo still works. It runs in the browser with a fixed sample plan, is labelled as demo data and makes no Sarvam call.

Microphone access needs `localhost` or HTTPS.

## Put it online

Set up for Vercel.

1. Import the repository at [vercel.com/new](https://vercel.com/new) and add `SARVAM_API_KEY` as an environment variable.
2. In the project's Storage tab, add Supabase or Neon. PAPILLON reads the `DATABASE_URL` or `POSTGRES_URL` that they set, and creates its own tables.
3. Redeploy, because a running deployment does not see new variables.

Functions run in Mumbai (`vercel.json`), so choose a database region close to it. Spending stops at `SARVAM_DAILY_BUDGET_INR`, 60 rupees a day by default. A Vercel preview stops at half of that, so tests cannot use up the budget of the public site. When it is used up, the home page says so, says when it comes back, and offers the guided demo.

## Check it

```bash
npm run typecheck && npm run lint && npm test && npm run build
npm run benchmark -- https://your-site.vercel.app    # 20 requests to a deployed site, writes BENCHMARKS.md
npm run check:site -- https://your-site.vercel.app   # one full journey on a deployed site, writes docs/LIVE_CHECK.md
```

## More

[Architecture](ARCHITECTURE.md) · [Build log](BUILD_LOG.md) · [Benchmarks](BENCHMARKS.md) · [Backlog](docs/BACKLOG.md) · [Sarvam feedback](docs/SARVAM_FEEDBACK.md) · [Hackathon rules](RULES.md) · [Submission](SUBMISSION.md)

## Provenance

All code was written for this hackathon after it opened, with Claude Code as the coding agent. No earlier project code was reused. Dependencies are listed in `package.json`. The fonts, Bricolage Grotesque and Instrument Sans, are under the SIL Open Font License. The butterflies are original: painted by code from the hash of each result, then sampled into WebGL particles by our own shader. The sample bill was made for this project and its company does not exist.

MIT License.
