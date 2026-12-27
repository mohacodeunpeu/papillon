# Build log

Times are in Paris time (CET). Commits are in the git history.

## Day 1: 24 December 2026

The hackathon opened at 19:30. Before that, only the rules and the Sarvam documentation were read.

**Built**

- Engine with an enforced state machine, a permission check, three tools and read-back verification
- Adapters for Saaras v4, Sarvam 105B and Bulbul v4 Flash, with timeouts, validation and a spend cap
- Voice and text interface, FIRST MOVE, Action Receipt, finished actions and a guided demo
- Spoken approval guarded by Sarvam Prism, spoken changes, and a Postgres store
- Second version: written documents, focus sprints, hands-free moves, a particle butterfly driven by the state of the run, and a new landing page
- Third version, after a critical review of the second: the approval screen shows the finished object instead of a form, photos and PDFs are read with Document AI, the plan appears while it is written, unfinished moves come back, calendar blocks are followed up, results open in Google Calendar, Gmail and WhatsApp, and each receipt has its own butterfly

**Checked**

- 101 automated tests, type check, lint and production build
- Voice loop driven in Chrome with a stubbed Sarvam network: speak, hear the question, change the time, approve, receipt
- Photo journey driven in Chrome with the same stub: sample bill, text read, letter prepared, approved, opened as a Gmail link
- Guided demo driven in Chrome at 1280 px and 375 px: four moves, two file downloads, a sprint that survives a page reload, erase

**Found**

- `completionsV2` in the Sarvam JavaScript SDK ignores `additionalBodyParameters`. See `docs/SARVAM_FEEDBACK.md`

**Not done**

- No call to the real Sarvam API yet. Everything that involves Sarvam is tested against a stubbed network only
- No public deployment yet

## Day 2: 25 December 2026

**Built**

- Hosting path for Vercel: Mumbai region, and database addresses as the Neon and Supabase add-ons write them
- README with screens of the guided demo and steps to put the app online
- First deployment on Vercel. The page opens; the app itself waits for its key and its database
- The guided demo now runs the same engine inside the browser. It needs no key, no database and no connection
- `npm run check:site`, which walks a deployed site as a visitor would: photo, plan, spoken question, hesitant answer, spoken change, spoken yes, receipt, erase
- Hindi in the whole journey: hearing, planning, speaking, and a spoken yes that is translated and checked a second time
- PAPILLON comes back at the promised time: the calendar entry leads to the work, one tap starts it as a sprint, and the sprint's receipt closes the block
- Supabase database in Mumbai, connected to the public site
- Sarvam key added on the server in the evening. The public site runs in real mode
- Number check: a number or an address that the user never gave becomes a blank, and a blank blocks approval
- The daily budget now counts what a plan really cost. Before, it kept the worst case, so a day of tests used up most of what visitors could use

**Checked**

- First test against a real Postgres 16 server instead of the in-memory one, with two production servers sharing it
- Guided demo (desktop) and photo journey driven in Chrome on that setup, the second with a stubbed Sarvam network
- Guided demo driven in Chrome at 1280 px and 375 px on a server with no key and no database, then once more with the network cut after loading
- Hindi voice journey driven in Chrome at 1280 px and 375 px with a stubbed Sarvam network: question, "yes, but at six", changed block, yes, receipt
- The return at the promised time driven in Chrome at 1280 px and 375 px with a fast clock: receipt left open, ring at the start, sprint, receipt, no more question
- Then once on the real clock: a block set about a minute ahead opened in the tab at its start
- "Did it happen?" driven in Chrome at 375 px for the first time: a block set in the past, moved to a new day, approved again, then confirmed
- First calls to the real Sarvam API at 18:33. The bill was read, the plan was refused. After the fixes, a full journey passed 10 steps of 10 on the public site at 19:12: `docs/LIVE_CHECK.md`

**Found and fixed**

- Two servers that started on an empty database both tried to create the tables, and 8 of the first 16 requests failed. After the fix, 16 of 16 succeed
- The address that Supabase's Vercel add-on provides carries a `supa` marker that Postgres refuses
- A site without a database answered "Something broke on our side". It now says what is missing
- Word edges in the hesitation check only worked for Latin letters, and ड़ can be stored in two ways. Both would have let a Hindi "but" or "leave it" through
- The start time of a block only accepted multiples of five minutes, so a time such as 18:07 could not be approved
- A plan wrapped in a code fence cost a second request, a refused request left no reason in the log, and a suspended audio context on an iPhone could have ended a recording as silence
- The list of languages was dark text on a dark background until it was opened in Chrome

**Languages**

- Bengali, Marathi, Telugu and Tamil use the same table and the same checks as Hindi. Tested against a stubbed network only, and no native speaker has read their sentences yet

**Found with the real model, and fixed**

- With one schema for all tools, Sarvam 105B left required fields empty or never closed its JSON. Now each tool has its own schema
- It copied account 5520-118 as 5520-112 in a letter that looked perfect. This is why the number check exists
- It added tasks such as "send the letter", which only repeat a draft that is already there. Asking it not to was not enough, so code leaves them out
- "Make the subject shorter" came back with the same subject. An unchanged edit is now asked for once more

**Not done**

- No test with a real voice or on a real iPhone
- Indian languages stay on their own branches until each one passes with the real API

## Day 3: 26 December 2026

**Measured**

- The benchmark ran on the public site at 01:06: 20 requests of 20 became a plan, 15 first moves were verified and 5 sprints were started. Median 841 ms, 95th percentile 2.7 s: `BENCHMARKS.md`. It measured the code of 25 December, before the changes below
- On a preview at 03:20, with one task per worry: 20 requests of 20 became a plan, median 1.0 s, 95th percentile 1.5 s, and the full English journey passed 10 steps of 10
- The token count that the daily budget relies on arrives with real streamed answers. A plan used about 1,600 to 1,800 tokens in and 160 to 680 out

**Found and fixed**

- Two titles promised more than PAPILLON does: "Send the invoice to the customer" and "Book the moving company" only wrote a text. The rules now say that a title never promises to send, book, pay or cancel
- Plans for a single bill came with filler, such as an event to "open the email, check it and send it". New rules did not stop it, and neither did a question to Sarvam Prism about each task: it rated "open the letter and press send" as real work at 90% to 97%. The model now lists the worries first and says which one each task settles, and code keeps one task per worry
- With that list, one plan of 20 forgot the project the user had named. Code now sees a worry without a task and asks again
- One answer repeated itself until the token budget was gone, which took seven seconds. The stream is now cut as soon as the text only repeats
- A shorter subject came back with account 5520-112 instead of 5520-118. The number check caught it, but left the user a blank to fill in. The change is now asked for again, with the wrong number named
- In a test of the Marathi version, a subject was "shortened" to "...". Code now refuses an edit that leaves a title, a subject or a letter without a word, and asks for a clearly shorter text
- A task gave the deadline as 4 January 2026 when the bill says 2027. The number check missed it, because 2026 is also on the bill. It now compares the year of each date
- A test letter greeted the person who signs it. Code now sees this and asks again
- One plan of 20 was lost on a preview, because the model wrote only blanks twice in a row. A plan now gets a third try, and blanks stop each one within moments instead of after seven seconds
- In a test of the Tamil version, which is not public yet, "make it 6 pm" was taken as unclear. A change needed the same 90% as a yes, although it executes nothing. It now needs 60%, and a yes still needs 90%
- "Make the subject shorter" still came back unchanged at times. The second try now gives the line, its number of words and a limit, asks for three versions, and code takes the first one that is really shorter
- A letter to the electricity company asked "Can you not pay everything at once?", the question that the bill asks the customer. Code now compares the questions in a letter with the document and asks again
- The tests of this night used up the whole daily budget, which the public site shares, so real Sarvam calls stopped for visitors too. A preview now stops at half of the cap

**Not done**

- No test with a real voice or on a real iPhone
- The benchmark on the public site is older than these rules. A second one follows once they are live

## Day 4: 27 December 2026

The day starts at midnight in India, which is 19:30 on 26 December in Paris.

**Built**

- The home page knows when the budget for real Sarvam calls is used up. Before, it still offered the microphone, and visitors were refused only after they had told their story. Now it says when the budget comes back, in their own time, and puts the guided demo first. It does so as soon as less than one whole visit is left, so nobody is cut off halfway

**Checked**

- Home page with a spent budget on a computer and a phone size: no microphone, no overflow, and the guided demo opens
- Both databases report the same amounts, for the day and for the visitor

## Day 5: 28 December 2026

The day starts at midnight in India, which is 19:30 on 27 December in Paris.

**Built**

- One version with everything that was waiting: one task per worry, the budget notice on the home page, and the Indian languages. It replaces four separate steps with one that was tested as a whole
- `SUBMISSION.md` is written around the real video: the story, the times measured in that run, and what is not proven

**Found and fixed**

A round on a preview at 19:50, with real Sarvam calls: each language once, then the 20 requests. English, Bengali and Marathi were fine. Hindi, Tamil and Telugu each spoiled the same step, "make the subject shorter".

- The request was only recognised by the English word "short" in the translation of what the user said. When it was not, no length was checked, and a Hindi subject came back as long as before. Code now knows how people ask for this in all six languages
- The Tamil subject came back in English. A shorter text now has to stay in its language
- The Telugu subject swapped the account number for the bill number, and the account was then nowhere in the letter. A shorter text can no longer lose a reference, unless the user asks for that
- Two of these three passed the automatic check, and only reading the log showed them. The check now refuses both
- A reason was read aloud as "before the 4 January … deadline", because code had refused a wrong year. Now it says "before the 4 January deadline"
- The second round, for these three languages, confirmed the Hindi and Tamil fix. It also showed a letter that was wrong: the bill says "we have not received payment", and the Hindi letter told the company that the user had not received the bill. The Telugu one said that the payment had not reached the user. Code now sees this in all six languages. Asking the model again was not enough, because the next Telugu letter said the same, so code takes that sentence out
- A short Telugu subject was refused because it left out the account number. Code now puts the number back itself
- "Add a short thank you" was taken as a wish for a shorter letter, and refused when the letter grew. It no longer is

**Measured**

On previews of this version, between 19:50 and 20:08 on 27 December, with real Sarvam calls and a synthetic voice. The first round ran before the fixes above, and only the languages that had a problem ran again after them.

| Language | Last run | What the runs before it showed |
| --- | --- | --- |
| English, Bengali, Marathi | 10 of 10 | Passed at the first run |
| Hindi | 10 of 10 | A subject that was not shorter, then a false sentence in the letter |
| Tamil | 10 of 10 | A subject that came back in English |
| Telugu | 10 of 10 | A lost account number, a refused edit, a false sentence. The last run began with a calendar block, so the letter was not edited again |

20 requests in English: all 20 became a plan, 15 first moves were verified and 5 sprints were started. Median 1.1 s, 95th percentile 2.2 s. One weak plan is left: "Send the first job application" promises to send, and leaves out the second application.

**Filmed**

- One real visit to the public site on 27 December at 01:05, in one take: 84 seconds with its captions, not sped up, with synthetic voices. It also shows a weakness of the version that was live then: a second task that only sends the first letter. The version above keeps one task per worry
