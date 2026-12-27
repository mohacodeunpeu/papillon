/** What Sarvam sends for a streamed chat answer: the text in small pieces, then a closing line. */
export const sse = (text: string) =>
  `${(text.match(/[^]{1,40}/g) ?? [])
    .map((content) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`)
    .join("")}data: [DONE]\n\n`;

export const streamed = (text: string) => new Response(sse(text), { headers: { "Content-Type": "text/event-stream" } });
