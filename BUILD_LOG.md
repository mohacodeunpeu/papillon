# Build log

Times are in Paris time (CET). Commits are in the git history.

## Day 1: 24 December 2026

The hackathon opened at 19:30. Before that, only the rules and the Sarvam documentation were read.

**Built**

- Engine with an enforced state machine, a permission check, three tools and read-back verification
- Adapters for Saaras v4, Sarvam 105B and Bulbul v4 Flash, with timeouts, validation and a spend cap
- Voice and text interface, FIRST MOVE, Action Receipt, finished actions and a guided demo

- Later the same evening: spoken approval guarded by Sarvam Prism, spoken changes, and a Postgres store

**Checked**

- 68 automated tests, type check, lint and production build
- Voice loop driven in Chrome with a stubbed Sarvam network: speak, hear the question, change the time, approve, receipt
- Guided demo driven in Chrome at 1280 px and 375 px: three moves, file download, page reload, erase

**Found**

- `completionsV2` in the Sarvam JavaScript SDK ignores `additionalBodyParameters`. See `docs/SARVAM_FEEDBACK.md`

**Not done**

- No call to the real Sarvam API yet. Everything that involves Sarvam is tested against a stubbed network only
- No public deployment yet
