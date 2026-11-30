/**
 * The agents' DeepSeek fallback through OpenRouter (Anthropic tool-use messages in, the same shape
 * back). Its own file so it can be tried on its own (30 Nov 2026: Claude hit its usage limit and
 * the agents had to run on this alone).
 */
import type { AgentModelResponse } from "./agent";

/** Translates Anthropic-style tool-use messages to OpenRouter/OpenAI chat-completions format for DeepSeek fallback. */
export async function agentOpenRouter(
  o: { key: string; model: string; onUsage?: (u: { prompt_tokens?: number; completion_tokens?: number } | undefined) => void; log?: (...a: unknown[]) => void },
  system: string,
  messages: { role: string; content: unknown }[],
  tools: unknown[],
  finish?: string,
): Promise<AgentModelResponse | null> {
  if (!o.key) return null;
  const log = o.log ?? (() => {});
  const oaMessages: Record<string, unknown>[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (typeof m.content === "string") {
      oaMessages.push({ role: m.role, content: m.content });
      continue;
    }
    const blocks = Array.isArray(m.content) ? (m.content as Record<string, unknown>[]) : [];
    if (m.role === "assistant") {
      const text = blocks.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n");
      const toolCalls = blocks
        .filter((b) => b.type === "tool_use")
        .map((b) => ({ id: String(b.id), type: "function", function: { name: String(b.name), arguments: JSON.stringify(b.input ?? {}) } }));
      oaMessages.push({ role: "assistant", content: text || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) });
    } else {
      const results = blocks.filter((b) => b.type === "tool_result");
      const texts = blocks.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n");
      for (const r of results) {
        oaMessages.push({ role: "tool", tool_call_id: String(r.tool_use_id), content: String(r.content ?? "") });
      }
      if (texts) oaMessages.push({ role: "user", content: texts });
    }
  }
  const oaTools = (tools as { name: string; description: string; input_schema: unknown }[]).map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.input_schema },
  }));

  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${o.key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: o.model,
        max_tokens: 4096,
        temperature: 0,
        reasoning: { enabled: false },
        // Do not set zdr:true on tool-calling requests — OpenRouter often returns 404
        // ("No endpoints found that support tool use") when ZDR is combined with `tools`.
        provider: { data_collection: "deny" },
        messages: oaMessages,
        // On the forced round only that tool is offered: DeepSeek ignored tool_choice and queried again (30 Nov 2026).
        tools: finish ? oaTools.filter((t) => t.function.name === finish) : oaTools,
        ...(finish ? { tool_choice: { type: "function", function: { name: finish } } } : {}),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const j = (await r.json()) as {
      choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    o.onUsage?.(j.usage);
    if (!r.ok) {
      log("agent openrouter refused", r.status, j?.error?.message ?? "");
      return null;
    }
    const msg = j.choices?.[0]?.message;
    if (!msg) return null;
    const content: AgentModelResponse["content"] = [];
    if (msg.content) content.push({ type: "text", text: msg.content });
    for (const tc of msg.tool_calls ?? []) {
      let input: Record<string, unknown> = {};
      try { input = JSON.parse(tc.function.arguments || "{}"); } catch { /* empty */ }
      content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
    }
    return { content };
  } catch (e) {
    log("agent openrouter failed", String(e));
    return null;
  }
}
