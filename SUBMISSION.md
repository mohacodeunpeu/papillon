# Submission

Ready to copy. The official form will be published on Discord.

- **Project**: PAPILLON
- **Track**: Stop Procrastinating
- **Problem**: we know what we should do, and we plan it instead of doing it
- **Live link**: https://papillon-kappa.vercel.app
- **Code**: https://github.com/mohacodeunpeu/papillon
- **Page for the judges**: [docs/JUDGES.md](docs/JUDGES.md)
- **Video**: 84 seconds, one real run on the live site. Link to add once it is posted
- **Sarvam products**: Saaras v4, Document AI, Sarvam 105B, Sarvam Prism, Bulbul v4 Flash

## One line

You say what you have been putting off. PAPILLON prepares it, waits for your yes, does it, and proves it.

## Short pitch, 30 seconds

You already have ten productivity apps, and the letter to your landlord is still not written.

Planning feels like progress, so we keep planning. PAPILLON does the opposite. You talk for twelve seconds. It leaves you one move, and that move is already prepared: the letter, the calendar block or the document is on your screen.

Say "maybe later" and nothing happens. Say "yes, do it" and it is done, then read back and compared with what you approved.

An assistant gives you an answer. PAPILLON gives you a receipt.

## Long pitch, 90 seconds

The heating in Sam's flat has been broken for a week. Sam also has a statistics exam on Monday. The letter is short, and it has been waiting for seven days.

Sam does not need a better list. Sam needs the first step to be smaller than the excuse.

So Sam talks to PAPILLON. Saaras v4 writes it down. Sarvam 105B breaks it into tasks and prepares each one, while Sam watches. Then fixed rules, not the model, choose one move. The letter is already written.

Bulbul reads the move aloud and asks: shall I do it? Sam says "hmm, maybe later". Nothing happens. Sam says "make the subject shorter", and it changes. Sam says "yes, do it". Sarvam Prism has to be at least 90% sure that this was a yes, and a single hesitant word is enough to stop it.

Then comes the part that most assistants skip. PAPILLON reads the saved letter back, compares it with what Sam approved, and only then gives a receipt. If they differ, there is no receipt.

The model proposes. Code decides. The person approves.

Don't just plan it. Do it.

## What the video shows

One real visit to the live site on 27 December, in one take, not sped up. Both voices are synthetic, and the video says so.

| What happens | What was measured in that run |
| --- | --- |
| Sam speaks for 12 seconds | Saaras v4 wrote it down word for word in 1.6 s |
| The plan appears | Sarvam 105B finished it in 2.6 s |
| "Hmm, maybe later" | Nothing was executed |
| "Make the subject shorter" | The new subject came back in 0.6 s, for approval |
| "Yes, do it" | Sarvam Prism was 96% sure. The letter was saved, and 2 checks passed |

The letter is saved and ready to send. PAPILLON does not send it.

## Answers for the judges

**Why not a chatbot?** A chatbot ends with text, and the work is still yours. Here the run ends with a saved result that was read back and checked.

**What if the model is wrong?** It cannot act. Only an approval leads to an execution, and code checks the numbers and dates it wrote. What it does not know becomes a blank for you to fill in.

**What if it mishears a yes?** It runs nothing below 90%, and nothing after a hesitant word.

**What did you measure?** 20 requests on the live site on 26 December: all 20 became a plan, half of them in 841 ms or less. 15 first moves were executed and verified, and the other 5 were focus sprints. A script filled in the blanks, so this says nothing about how good the texts are.

**What is not proven?** Real voices, a real iPhone, and use over several weeks.
