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
