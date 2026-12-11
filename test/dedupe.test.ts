import { describe, expect, it } from "vitest";
import { dedupeEvent, dedupeStreamingBinding } from "../src/agent/dedupe-ai-binding";

describe("dedupeEvent", () => {
  it("drops the native response when an OpenAI-style delta carries the same text", () => {
    const out = JSON.parse(dedupeEvent(JSON.stringify({ response: "Hi", choices: [{ delta: { content: "Hi" } }] })));
    expect(out.response).toBeUndefined();
    expect(out.choices[0].delta.content).toBe("Hi");
  });
  it("drops duplicate top-level tool_calls", () => {
    const tc = [{ index: 0, function: { arguments: "{}" } }];
    const out = JSON.parse(dedupeEvent(JSON.stringify({ tool_calls: tc, choices: [{ delta: { tool_calls: tc } }] })));
    expect(out.tool_calls).toBeUndefined();
  });
  it("leaves native-only events and [DONE] alone", () => {
    const native = JSON.stringify({ response: "Hi" });
    expect(dedupeEvent(native)).toBe(native);
    expect(dedupeEvent("[DONE]")).toBe("[DONE]");
  });
});

describe("dedupeStreamingBinding", () => {
  it("rewrites SSE events split across chunks", async () => {
    const enc = new TextEncoder();
    const sse =
      `data: ${JSON.stringify({ response: "A", choices: [{ delta: { content: "A" } }] })}\n\n` +
      `data: ${JSON.stringify({ response: "B", choices: [{ delta: { content: "B" } }] })}\n\ndata: [DONE]\n\n`;
    const fake = {
      run: async () =>
        new ReadableStream<Uint8Array>({
          start(c) {
            // split mid-event to exercise buffering
            c.enqueue(enc.encode(sse.slice(0, 30)));
            c.enqueue(enc.encode(sse.slice(30)));
            c.close();
          }
        })
    } as unknown as Ai;
    const stream = (await dedupeStreamingBinding(fake).run("m" as never, {} as never)) as unknown as ReadableStream;
    const text = await new Response(stream).text();
    const events = text.split("\n\n").filter(Boolean).map((e) => e.replace(/^data: /, ""));
    expect(events).toHaveLength(3);
    expect(JSON.parse(events[0])).toEqual({ choices: [{ delta: { content: "A" } }] });
    expect(events[2]).toBe("[DONE]");
  });
  it("passes non-stream results through", async () => {
    const fake = { run: async () => ({ response: "ok" }) } as unknown as Ai;
    expect(await dedupeStreamingBinding(fake).run("m" as never, {} as never)).toEqual({ response: "ok" });
  });
});
