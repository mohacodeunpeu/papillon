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

## 3. Line breaks missing under a strict schema with `minLength`

`sarvam-105b`, `response_format: json_schema`, `strict: true`.

- While the body of an email had `minLength: 1`, drafts came back as one paragraph. After we removed it from that field, line breaks were back in all six runs of the next round. Other parts of the prompt changed too, so this is a strong hint, not a proof.
- Our guess: the constrained decoder does not allow an escape such as `\n` in a string that has a length limit.
- Suggestion: list the supported JSON schema keywords in the docs.

## 4. Structured output that never closes

- Three plans and two short edits ran to `max_tokens` with `finish_reason: length` and no complete JSON object. Each plan took about 7 seconds to get there.
- It happened with one flat schema that told the model to leave unused fields empty, and with edits that returned the whole object. It has not come back since each tool has its own schema and an edit returns only the changed fields.

## 5. Numbers copied with a wrong digit

- One letter written in Hindi gave account `5520-112`. The bill said `5520-118`.
- One letter written in Telugu gave reference `NL-84210`. The bill said `NL-84213`.
- Each was seen once, with temperature 0.3. The prompt asked for exact copies.
- Our way around it: code compares every number with the source and turns a strange one into a blank.

## 6. An edit in an Indian language that changes nothing

- "Make the subject shorter" worked in English. In one round of tests the same request in Hindi, Bengali, Marathi and Telugu returned the subject word for word.
