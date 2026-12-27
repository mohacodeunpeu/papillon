# Architecture

```mermaid
flowchart LR
  Voice[Voice, up to 28 s] --> STT[Saaras v4]
  STT --> LLM[Sarvam 105B<br/>strict JSON schema]
  Typed[Typed text] --> LLM
  Photo[Photo or PDF] --> Vision[Document AI]
  Vision -->|text, as data| LLM
  LLM -->|proposal| Rules[Validation and ranking<br/>plain code]
  Rules --> Move[FIRST MOVE]
  Move -->|spoken answer| Prism[Sarvam Prism<br/>yes, no, change or unclear]
  Prism -->|change| Move
  Prism -->|clear yes| Gate
  Move -->|user edits and taps| Gate[Permission check]
  Gate --> Tool[Tool runs once]
  Tool --> Verify[Read back and compare]
  Verify --> Receipt[Action Receipt]
  Receipt --> TTS[Bulbul v4 Flash]
```

## The model proposes, code decides

Sarvam 105B estimates urgency, impact and effort and prepares the action. It cannot execute anything.

1. `planner.ts` gives the model one strict JSON schema per tool and validates the answer with Zod. An event with an impossible or past date becomes a plain task.
2. `facts.ts` compares every number and email address in the plan with the user's words and document. One that is in neither becomes a `[blank]`, and so does the year of a date that contradicts them.
3. `priority.ts` ranks tasks with a fixed formula, so the same estimates always give the same first move.
4. `authorize` in `engine/engine.ts` re-checks the values the user approved: same tool, valid fields, future date, no `[blanks]`.
5. `engine/executor.ts` runs the tool, reads the result back from storage and compares it with the approval.
6. A receipt exists only if every check passed. The spoken report is built from the receipt, not written by the model.

The plan is read token by token, so each task shows up as soon as its title is complete. If code finds a problem in the answer, a second request names it. A third one follows only when there is still nothing to show. A stream that turns into blanks, or repeats itself, is stopped early, and after a cut stream the next request is a plain one. Only a validated plan is ever stored.

The model lists the user's worries before it writes any task, and says which worry each task settles. Code keeps one task per worry: a letter if there is one, a plain to-do only if there is nothing better. Without this, a finished letter came with a second task to send it. When a worry has no task, the second request names it, and until every worry has one, code leaves nothing out.

The number check exists because of a real run: the model copied account 5520-118 as 5520-112, and the letter looked perfect.

A letter is checked for whose voice it uses as well. When a bill says "we have not received payment" and the letter repeats that as if the user had said it, code takes the sentence out. A text that the user asked to shorten has to be shorter, stay in its language and keep its account number.

## Text from a photo is data

A letter can contain any sentence, including one that looks like an instruction. Its text goes to the planner inside a `<document>` tag, as facts about the user's situation. Even if the model were misled, it could only change a proposal: the user sees the exact result on screen, and nothing runs without their approval.

The first bytes of the file decide its type. PDFs are limited to 3 pages, counted before anything is paid for.

## Approving by voice

A misheard yes is the worst mistake this product can make, so a spoken answer passes three gates:

1. Sarvam Prism must rate "approve" at 90% or more.
2. Any hesitant word, such as "but", "wait" or "if", blocks the approval whatever the model says. The list covers English, the five Indian languages, and Hindi written in Latin letters.
3. The approved values go through the same `authorize` check as the button.

"Make it 6 pm" is a change, never an approval. It executes nothing, so 60% is enough for it. Sarvam 105B returns only the fields that change, the screen shows the result, and PAPILLON asks again. The receipt keeps the words that approved the action and the probability.

In an Indian language, a yes has to hold twice. Mayura translates the answer, Prism reads both versions, and a hesitant word in either one blocks the approval. Prism's own documentation reports that far fewer Indian-language answers reach 90% than English ones, so the translation helps it decide without lowering the bar. It also catches what a word list cannot: Bengali, Telugu and Tamil put "if" and "not" inside the verb. If the translation fails, nothing is executed.

## Languages

`src/lib/languages.ts` holds everything that depends on the language: the voice, the fixed sentences around the plan, how a time is said, and the examples. The language is stored with the run, so a plan started in Hindi stays in Hindi. A language is added to that table only when every sentence, voice, time format and hesitant word it needs is there, and it reaches `main` only after `npm run check:site -- <site> <language code>` has passed with real Sarvam calls.

Sarvam 105B sometimes puts an English subject above a letter in Hindi, and does it again when asked. Mayura then translates the subject. If a number changed on the way, or the translation fails, the subject stays as it was.

## State machine

`INPUT → UNDERSTAND → PLAN → APPROVAL → EXECUTE → VERIFY → REPORT`

- `EXECUTE` can only be reached from `APPROVAL`. Tests assert this.
- `REPORT → APPROVAL` offers the next task. Each task needs its own approval.
- `EXECUTE` and `VERIFY` can end in `FAILED`, which can only offer the task again.
- Saving a run is a compare-and-swap on a version number, so approving twice executes once.

## When the time comes

A calendar entry carries the address of the site in its `URL` field, and one of the checks after execution reads it back. The link holds no identifier: `openWork` finds the blocks of the next day, and the home page shows the one whose time has come, from 30 minutes before its start.

`begin` turns that block into a focus sprint. Its content comes from the block that was approved, so no model is asked. The run starts in `APPROVAL` like any other, and "Start now" goes through the same `approve` call as every button. When the sprint earns its receipt, the block is marked as done, so nobody is asked whether it happened.

The reminder itself comes from the user's calendar, which works on every phone without a permission. PAPILLON sends no notification of its own.

## Nothing prepared is lost

- `openWork` lists every plan with a waiting move. The user can pick it up or let it go.
- When a calendar block is over, the home page asks whether it happened. "Yes" is stored on the receipt as the user's answer. "No" offers the same block on the next possible day in a new plan, which needs a new approval.

## The guided demo runs in the browser

The code in `src/lib/engine` has no server dependency. The server runs it for live plans. The guided demo runs the same state machine, permission check, tools and read-back in the visitor's browser, with a scripted plan instead of a model call. It works without a key, a database or a connection, so an outage or an empty credit balance never leaves a visitor with nothing to try.

## Tools

| Tool | Effect | Checks |
| --- | --- | --- |
| `create_event` | Builds an `.ics` file | Parses the file again; title, start and duration match |
| `draft_reply` | Saves an edited reply. Never sends it | Stored text matches |
| `write_document` | Saves an edited document | Stored text matches |
| `focus_sprint` | Times a session the user carries out | Both ends timed by PAPILLON, at least 20 s; the user's own account is stored |
| `create_task` | Adds a task to the list | Stored task matches |

A focus sprint is the one action PAPILLON does not carry out itself. The run stays in `EXECUTE` until the user ends it. The receipt gives the measured time and quotes the user. It never claims to have checked the work.

After a receipt, `lib/handoff.ts` builds links that open the user's own apps with the verified copy filled in. They need no account access. Sending stays with the user.

## The butterfly

`components/stage/genome.ts` reads the SHA-256 of a result as a genome: six palettes, three forewings, four hindwings, and the margin, band, spots and eyespots. The same hash always gives the same wings. `wings.ts` paints them, both for the particle cloud and for the still butterflies on the Finished page.

`components/stage` draws one WebGL particle cloud behind every page. Its shape follows the state of the run: scattered while the user talks, an amber chrysalis while a move waits for approval, the wings of that receipt once it is verified. Pages reserve a `StagePlace` and the butterfly flies to it. The microphone level moves it. Without WebGL the page shows a drawn butterfly, and with reduced motion the cloud stays still.

## Sarvam APIs

Contracts read from docs.sarvam.ai on 24 December 2026.

| Use | Model | Endpoint | Limits used |
| --- | --- | --- | --- |
| Speech to text | `saaras:v4` | `POST /speech-to-text` | 30 s per file, `en-IN` |
| Photos and PDFs | Document AI | `POST /doc-ai/v1/job/parse`, then status and results | 3 pages, polled every 1.5 s for up to 50 s |
| Planning | `sarvam-105b` | `POST /v2/chat/completions` | 4,096 output tokens, low reasoning, streamed |
| Spoken changes | `sarvam-105b` | `POST /v2/chat/completions` | 2,048 output tokens, streamed. No reasoning on the first try |
| Spoken answers | `sarvam-prism` | `POST /v2/systemone` | One choice question |
| Speech | `bulbul:v4-flash` | `POST /text-to-speech` | 2,500 characters, `en-IN` |

Each adapter in `src/lib/sarvam` uses the official `sarvamai` SDK, sets a timeout, retries once at most, validates the response and maps errors to a message that is safe to show. `budget.ts` reserves the worst-case cost before each call and refuses calls above a daily or per-session cap. After a plan or a spoken change, it reads the token count from the answer and gives the rest back. A request that failed or did not say what it used counts as the worst case. When less than one whole visit is left, `/api/state` says when the budget comes back, and the home page offers the guided demo instead of the microphone.

## Data and privacy

- An unguessable `HttpOnly` cookie identifies a browser. There are no accounts. Every query is scoped to it.
- `Store` in `engine/store.ts` has three implementations that pass the same tests: Postgres when `DATABASE_URL` or `POSTGRES_URL` is set, SQLite for local use, and the browser's own storage for the guided demo.
- On Supabase the tables live in a `papillon` schema, because the `public` schema is exposed through its REST API.
- Photos and PDFs are passed on to Sarvam and not stored here. Sarvam keeps them for up to 8 days. Only the file name is saved with the plan.
- Audio is sent to Sarvam and is not stored here. Text is stored until the user erases it.
- The speech route accepts a run id, not text, so it cannot be used as a free text-to-speech proxy.

## Known limits

- SQLite needs a persistent disk. On Vercel, live mode stays off without a database address.
- Several instances can start at once on an empty database. The table setup retries when another instance creates the same object first.
- The per-session cap can be reset by clearing cookies. The daily cap cannot.
- Buttons, labels and receipts are in English in every language. What the user says, reads in the plan and hears is in the chosen one.
