// Works around duplicated tokens when streaming Llama 3.3 through workers-ai-provider.
//
// Workers AI streams each SSE event for this model in BOTH formats at once:
//   { "response": "Hi", "tool_calls": [...], "choices": [{ "delta": { "content": "Hi", "tool_calls": [...] } }] }
// workers-ai-provider (v4.0.1) reads both fields, so every text token and every
// tool-call argument fragment is emitted twice ("HiHi", garbled tool JSON).
//
// This wrapper rewrites streamed events so that when an OpenAI-style `choices[0].delta`
// is present, the duplicate native `response` / `tool_calls` fields are removed.
// Non-streaming calls pass through untouched.

type SSEEvent = Record<string, unknown> & {
  choices?: { delta?: Record<string, unknown> }[];
};

export function dedupeStreamingBinding(ai: Ai): Ai {
  return new Proxy(ai, {
    get(target, prop, receiver) {
      if (prop !== "run") {
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return async (...args: unknown[]) => {
        const result = await (target.run as (...a: unknown[]) => Promise<unknown>)(...args);
        return result instanceof ReadableStream
          ? result.pipeThrough(dedupeSSE())
          : result;
      };
    }
  });
}

/** Exported for tests. */
export function dedupeEvent(data: string): string {
  if (data === "[DONE]") return data;
  let event: SSEEvent;
  try {
    event = JSON.parse(data) as SSEEvent;
  } catch {
    return data;
  }
  const delta = event.choices?.[0]?.delta;
  if (!delta) return data;
  if (delta.content != null && "response" in event) delete event.response;
  if (Array.isArray(delta.tool_calls) && "tool_calls" in event) delete event.tool_calls;
  return JSON.stringify(event);
}

function dedupeSSE(): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";

  const rewrite = (block: string) =>
    block
      .split("\n")
      .map((line) => (line.startsWith("data:") ? `data: ${dedupeEvent(line.slice(5).trim())}` : line))
      .join("\n");

  return new TransformStream({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      // SSE events are separated by a blank line; only rewrite complete events.
      let idx = buffer.search(/\r?\n\r?\n/);
      while (idx !== -1) {
        const sepLen = buffer.slice(idx).match(/^\r?\n\r?\n/)![0].length;
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + sepLen);
        controller.enqueue(encoder.encode(`${rewrite(block)}\n\n`));
        idx = buffer.search(/\r?\n\r?\n/);
      }
    },
    flush(controller) {
      buffer += decoder.decode();
      if (buffer.length > 0) controller.enqueue(encoder.encode(rewrite(buffer)));
    }
  });
}
