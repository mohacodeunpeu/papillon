# Architecture

```mermaid
flowchart LR
  Voice[Voice, up to 28 s] --> STT[Saaras v4]
  STT --> LLM[Sarvam 105B<br/>strict JSON schema]
  Typed[Typed text] --> LLM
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

1. `planner.ts` validates the proposal with Zod. An event with an impossible or past date becomes a plain task.
2. `priority.ts` ranks tasks with a fixed formula, so the same estimates always give the same first move.
3. `authorize` in `engine.ts` re-checks the values the user approved: same tool, valid fields, future date, no `[blanks]`.
4. `executor.ts` runs the tool, reads the result back from storage and compares it with the approval.
5. A receipt exists only if every check passed. The spoken report is built from the receipt, not written by the model.

## Approving by voice

A misheard yes is the worst mistake this product can make, so a spoken answer passes three gates:

1. Sarvam Prism must rate "approve" at 90% or more.
2. Any hesitant word, such as "but", "wait" or "if", blocks the approval whatever the model says.
3. The approved values go through the same `authorize` check as the button.

"Make it 6 pm" is a change, never an approval. Sarvam 105B edits the action, the screen shows it, and PAPILLON asks again. The receipt keeps the words that approved the action and the probability.

## State machine

`INPUT → UNDERSTAND → PLAN → APPROVAL → EXECUTE → VERIFY → REPORT`

- `EXECUTE` can only be reached from `APPROVAL`. Tests assert this.
- `REPORT → APPROVAL` offers the next task. Each task needs its own approval.
- `EXECUTE` and `VERIFY` can end in `FAILED`, which can only offer the task again.
- Saving a run is a compare-and-swap on a version number, so approving twice executes once.

## Tools

| Tool | Effect | Checks |
| --- | --- | --- |
| `create_event` | Builds an `.ics` file | Parses the file again; title, start and duration match |
| `draft_reply` | Saves an edited reply. Never sends it | Stored text matches |
| `write_document` | Saves an edited document | Stored text matches |
| `focus_sprint` | Times a session the user carries out | Server clock for both ends, at least 20 s; the user's own account is stored |
| `create_task` | Adds a task to the list | Stored task matches |

A focus sprint is the one action PAPILLON does not carry out itself. The run stays in `EXECUTE` until the user ends it. The receipt gives the measured time and quotes the user. It never claims to have checked the work.

## The butterfly

`components/stage` draws one WebGL particle cloud behind every page. Its shape follows the state of the run: scattered while the user talks, an amber chrysalis while a move waits for approval, open wings once it is verified. Pages reserve a `StagePlace` and the butterfly flies to it. The microphone level moves it. Without WebGL the page shows a drawn butterfly, and with reduced motion the cloud stays still.

## Sarvam APIs

Contracts read from docs.sarvam.ai on 24 December 2026.

| Use | Model | Endpoint | Limits used |
| --- | --- | --- | --- |
| Speech to text | `saaras:v4` | `POST /speech-to-text` | 30 s per file, `en-IN` |
| Planning | `sarvam-105b` | `POST /v2/chat/completions` | 4,096 output tokens, low reasoning |
| Spoken answers | `sarvam-prism` | `POST /v2/systemone` | One choice question |
| Speech | `bulbul:v4-flash` | `POST /text-to-speech` | 2,500 characters, `en-IN` |

Each adapter in `src/lib/sarvam` uses the official `sarvamai` SDK, sets a timeout, retries once at most, validates the response and maps errors to a message that is safe to show. `budget.ts` reserves the worst-case cost before each call and refuses calls above a daily or per-session cap.

## Data and privacy

- An unguessable `HttpOnly` cookie identifies a browser. There are no accounts. Every query is scoped to it.
- `Store` in `server/store.ts` has two implementations that pass the same tests: SQLite for local use, and Postgres when `DATABASE_URL` is set.
- On Supabase the tables live in a `papillon` schema, because the `public` schema is exposed through its REST API.
- Audio is sent to Sarvam and is not stored here. Text is stored until the user erases it.
- The speech route accepts a run id, not text, so it cannot be used as a free text-to-speech proxy.

## Known limits

- SQLite needs a persistent disk. On Vercel the app refuses to start a session without `DATABASE_URL`.
- The per-session cap can be reset by clearing cookies. The daily cap cannot.
- English only. Hindi will be added after the main journey is tested with real voices.
