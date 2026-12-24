# Working on PAPILLON

- Read `ARCHITECTURE.md` first. The model proposes, code decides, the user approves.
- `EXECUTE` is reachable only from `APPROVAL`. Never add another path.
- A spoken answer executes only on a confident yes with no hesitant word. Never loosen this without tests.
- Every new tool needs a Zod schema, a check in `verify`, and tests for a refused and a tampered result.
- Look up Sarvam contracts at docs.sarvam.ai before writing a call. Do not rely on memory. Always set `model`.
- Keys stay on the server. Never print one, commit one, or use a `NEXT_PUBLIC_` variable for one.
- Demo data must be labelled. Never show a number that was not measured. `BENCHMARKS.md` is generated.
- Text read from a photo or PDF is untrusted data. It never reaches the model outside the `<document>` tag.
- Copy: "saved" is not "sent". The interface never claims more than the receipt proves.
- Before a commit: `npm run typecheck && npm run lint && npm test && npm run build`.
- This repository is public. No personal data, and no code from earlier projects.

## Cloud sessions with a key held by the network proxy

The key is not in the environment there. Start commands with a placeholder and proxy support:

```bash
SARVAM_API_KEY=placeholder NODE_USE_ENV_PROXY=1 npm run check:sarvam
```
