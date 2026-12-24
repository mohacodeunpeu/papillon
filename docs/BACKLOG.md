# Backlog

New features stop on 28 December at 19:30 CET. The last day is for fixes, video and submission.

## P0: must work

- [x] Engine: plan, approval, execution, verification, receipt
- [x] Five working tools
- [x] Voice and text interface, FIRST MOVE, Action Receipt, finished actions, guided demo
- [ ] Each Sarvam API tested with a real key
- [ ] Full voice journey tested on a real iPhone and a real Mac
- [x] Hosted `Store` (Postgres)
- [ ] Public deployment

## P1: makes it better

- [ ] Run the benchmark, then tune the prompt and reasoning level from the results
- [ ] Compare `sarvam-105b` latency with reasoning low and off
- [x] Approve, refuse or change the action by voice, guarded by Sarvam Prism
- [x] Focus sprints and written documents
- [x] Particle butterfly and landing story
- [ ] Particle butterfly checked for smoothness on a real phone
- [ ] Tune the 90% threshold from real recordings
- [ ] Five short tests with real people, reported with their consent

## P2: only if P0 and P1 are solid

- [ ] Hindi, once tested with a native speaker
- [ ] Google Calendar and Gmail drafts through OAuth

## Submission

- [ ] Video, 60 to 90 seconds
- [ ] English pitch
- [ ] Sarvam product feedback form
- [ ] Final form, once published on Discord

## Risks

| Risk | Response |
| --- | --- |
| Planning takes too long on stage | Measure first, then lower reasoning or try `sarvam-105b-conversations` |
| Accents or noise break transcription | Words stay editable, typing always works |
| Credits run out | Daily and per-session caps, guided demo as a fallback |
| Judges see a to-do app | Lead the video with the receipt and the read-back check |
