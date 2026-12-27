# For the judges

**PAPILLON gets one avoided task done, and proves it.** You say or photograph what is weighing on you. It prepares one action, waits for your yes, does it, reads the result back and gives you a receipt. When the time you promised comes, it opens on the work.

Live: https://papillon-kappa.vercel.app

## Try it in 90 seconds

1. Tap **Try the guided demo**. It needs no account and no microphone. The plan is a fixed script, labelled as demo data. Everything after it is the real engine.
2. Watch the ranking: the model's order is replaced by fixed rules, and one move is left.
3. Drag the block to another time, then approve it. The receipt lists what was compared with your approval.
4. Set a block to start two minutes from now and leave the tab open. PAPILLON rings and opens on the work.

In live mode, add the photo or voice: tap **A sample bill**, or the microphone, then answer aloud. Try "maybe later" or "yes, but at 6". Neither executes anything.

To hear it in another language, pick one under the microphone before you speak. PAPILLON then listens, writes and speaks in it. Buttons stay in English.

## What is different

| Usual assistant | PAPILLON | Where to look |
| --- | --- | --- |
| Gives a list | Leaves one move, already prepared | [`priority.ts`](../src/lib/priority.ts), [`planner.ts`](../src/lib/planner.ts) |
| The model decides when to act | The model has no path to an action. Only `APPROVAL` leads to `EXECUTE` | [`state-machine.ts`](../src/lib/state-machine.ts), `authorize` in [`engine.ts`](../src/lib/engine/engine.ts) |
| Takes any "yeah" as a yes | A spoken yes needs 90% from Sarvam Prism and no hesitant word | [`decide.ts`](../src/lib/sarvam/decide.ts), [its tests](../tests/voice-answer.test.ts) |
| Says "Done!" | Reads the result back, compares it with what was approved, and refuses the receipt if they differ | `verify` in [`executor.ts`](../src/lib/engine/executor.ts) |
| Reminds you | Comes back at the promised time and starts the work with you | `begin` in [`engine.ts`](../src/lib/engine/engine.ts), [its tests](../tests/on-time.test.ts) |

## Sarvam, and why each one is there

| Product | Without it |
| --- | --- |
| Saaras v4 | You would have to type the thing you are avoiding |
| Document AI | You would have to read the bill first |
| Sarvam 105B, streamed with a strict schema | Nothing would be prepared |
| Sarvam Prism | A misheard yes could act |
| Bulbul v4 Flash | You would have to keep looking at the screen |
| Mayura | A yes in Hindi or Tamil would be checked in one language only |

Each call has a timeout, one retry, a validated response and a reserved cost. A daily budget stops the spending, not the user: the guided demo keeps working.

## What is proven, and what is not

- Tested automatically: the state machine, approval, tampered results, double clicks, two writers on one database, every Sarvam request and error against a stubbed network.
- Tested by hand in Chrome, on desktop and phone sizes: the guided demo, also with the connection cut.
- Tested on the public site with real Sarvam calls: [one full journey in English](LIVE_CHECK.md), 10 steps of 10, from a photo of an invented bill to the spoken receipt. One visit, with a synthetic voice.
- Measured on the public site with real Sarvam calls: [20 requests in English](../BENCHMARKS.md). All 20 became a plan, half of them in 841 ms or less. 15 first moves were executed and verified, and 5 were focus sprints, which were started. The blanks were filled by a script, so this says nothing about how good the texts are.
- Tested on a preview with real Sarvam calls: the same journey in Hindi, Bengali, Marathi, Telugu and Tamil, 10 steps of 10, one run each. The runs also found the mistakes listed in the [build log](../BUILD_LOG.md).
- **Not proven yet**: real voices, a real iPhone, and Indian-language texts read by a native speaker.
- PAPILLON writes messages and never sends them. It opens Gmail or WhatsApp with the text filled in, and you press send. The receipt says "saved", not "sent".

More: [architecture](../ARCHITECTURE.md), [build log with the mistakes](../BUILD_LOG.md), [benchmarks](../BENCHMARKS.md).
