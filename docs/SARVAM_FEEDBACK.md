# Notes for the Sarvam product feedback form

Only findings we reproduced. Not submitted yet.

## 1. The JavaScript SDK cannot turn reasoning off in a typed way

`sarvamai` 1.1.25, `client.chat.completionsV2`.

- The docs disable reasoning on `sarvam-105b` with `reasoning_effort: null`. The TypeScript type does not allow `null`.
- The usual way around a missing type, `requestOptions.additionalBodyParameters`, is accepted and silently ignored by `completionsV2`. Other methods, such as `textToSpeech.convert`, do merge it.
- Seen with a stubbed `fetch`: the request body had no `reasoning_effort`. The SDK source confirms that `completionsV2` sends the request without merging.
- Effect: a developer believes reasoning is off, but the default still applies, with its latency and cost.
- Suggestion: add `null` to the type, and merge `additionalBodyParameters` in `completionsV2`.

## 2. The docs give two defaults for `reasoning_effort`

The chat completions page says thinking on `sarvam-105b` is on by default at `low`. The page about adjusting the thinking level says the default is `medium`.
