# Backlog

New features stop on 28 December at 19:30 CET. The last day is for fixes, video and submission.

## P0: must work

- [x] Engine: plan, approval, execution, verification, receipt
- [x] Five working tools
- [x] Voice and text interface, FIRST MOVE, Action Receipt, finished actions, guided demo
- [x] Each Sarvam API tested with a real key
- [ ] Full voice journey tested on a real iPhone and a real Mac
- [x] Hosted `Store` (Postgres)
- [x] Public deployment

## P1: makes it better

- [x] Run the benchmark on the public site
- [ ] Tune the prompt from the results, then run it again
- [ ] Compare `sarvam-105b` latency with reasoning low and off
- [x] Approve, refuse or change the action by voice, guarded by Sarvam Prism
- [x] Focus sprints and written documents
- [x] Particle butterfly and landing story
- [x] The prepared result on screen, edited in place
- [x] Photos and PDFs through Document AI
- [x] Moves on hold, and "did it happen?" after a calendar block
- [x] Plan shown while it is written
- [x] The calendar entry leads back to the work when its time comes
- [x] Hand-off links to Google Calendar, Gmail, WhatsApp and PDF
- [x] Check that `sarvam-105b` streams with a strict JSON schema: it does, and the first title shows after about a second
- [ ] Particle butterfly checked for smoothness on a real phone
- [ ] Tune the 90% threshold from real recordings
- [ ] Five short tests with real people, reported with their consent

## P2: only if P0 and P1 are solid

- [x] Hindi in the whole journey
- [x] Bengali, Marathi, Telugu and Tamil: sentences, voices, times and hesitant words
- [x] A real run in each Indian language with `npm run check:site`, on a preview
- [ ] The same six runs on the public site, once this version is live
- [ ] Each Indian language checked by a native speaker
- [ ] Google Calendar and Gmail drafts through OAuth

## Submission

- [x] Video, 60 to 90 seconds
- [x] English pitch: `SUBMISSION.md`
- [ ] Sarvam product feedback form
- [ ] Final form, once published on Discord

## Risks

| Risk | Response |
| --- | --- |
| Planning takes too long on stage | Measure first, then lower reasoning or try `sarvam-105b-conversations` |
| Accents or noise break transcription | Words stay editable, typing always works |
| Document AI is slow or misreads a photo | The text it read is shown before planning, and can be removed |
| Credits run out | Daily and per-session caps. The guided demo runs in the browser and costs nothing |
| Judges see a to-do app | Lead the video with the receipt and the read-back check |
