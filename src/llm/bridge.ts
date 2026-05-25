import Anthropic from "@anthropic-ai/sdk";
import { buildSystemPrompt, buildUserPrompt } from "./prompts.js";
import type { DesignTokens, EditIntent } from "../types.js";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic();
    // Uses ANTHROPIC_API_KEY env var by default
  }
  return client;
}

export interface LLMEditResult {
  modifiedCode: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

/**
 * Send a component + edit intent to Claude API, get back modified code.
 */
export async function requestEdit(
  componentCode: string,
  tokens: DesignTokens,
  editIntent: EditIntent
): Promise<LLMEditResult> {
  const anthropic = getClient();
  const systemPrompt = buildSystemPrompt();
  const userPrompt = buildUserPrompt(componentCode, tokens, editIntent);

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 8192,
    system: systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
  });

  // Extract text content from response
  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text content in LLM response");
  }

  let modifiedCode = textBlock.text;

  // Strip markdown fences if the LLM added them despite instructions
  modifiedCode = modifiedCode
    .replace(/^```(?:tsx|jsx|typescript|javascript)?\n/m, "")
    .replace(/\n```\s*$/m, "");

  return {
    modifiedCode,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    model: response.model,
  };
}
