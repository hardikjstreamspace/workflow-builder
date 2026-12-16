import Anthropic from '@anthropic-ai/sdk';
import { asString, isObj, type Obj } from './utils';

export interface LlmRequest {
  provider: string;
  model?: string;
  url?: string;
  token?: string;
  system?: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
}

export interface LlmResult {
  text: string;
  model: string;
  provider: string;
  usage?: Obj;
}

export class LlmUnavailableError extends Error {}

const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/**
 * Calls the provider chosen in the node. Anthropic goes through the official SDK
 * (credentials: the node's token, else ANTHROPIC_API_KEY / an `ant auth login` profile).
 * OpenAI and "custom" use the OpenAI chat-completions API the node points at.
 */
export async function callLlm(req: LlmRequest): Promise<LlmResult> {
  const provider = req.provider || 'anthropic';
  if (provider === 'anthropic') return callAnthropic(req);
  if (provider === 'openai' || provider === 'custom') return callOpenAiCompatible(req);
  throw new LlmUnavailableError(
    `Provider "${provider}" cannot be called from test runs. Use Anthropic, OpenAI or a custom OpenAI-compatible endpoint.`,
  );
}

async function callAnthropic(req: LlmRequest): Promise<LlmResult> {
  const apiKey = req.token || process.env.ANTHROPIC_API_KEY;
  // Node configs may still name a model id from another provider's default.
  const model = req.model && req.model.startsWith('claude') ? req.model : DEFAULT_ANTHROPIC_MODEL;
  try {
    const client = apiKey ? new Anthropic({ apiKey }) : new Anthropic();
    const response = await client.messages.create({
      model,
      max_tokens: req.maxTokens && req.maxTokens > 0 ? req.maxTokens : 16000,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: 'user', content: req.user || '(empty message)' }],
    });
    if (response.stop_reason === 'refusal') throw new Error('The model declined to answer this request.');
    const text = response.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
    return { text, model: response.model, provider: 'anthropic', usage: response.usage as unknown as Obj };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      throw new LlmUnavailableError('Anthropic authentication failed: set ANTHROPIC_API_KEY on the server or a token in the node.');
    }
    if (e instanceof Anthropic.RateLimitError) throw new Error('Anthropic rate limit reached, retry later.');
    if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${e.status ?? ''}: ${e.message}`);
    if (e instanceof Error && /credential|api key|apiKey|authToken/i.test(e.message)) {
      throw new LlmUnavailableError('No Anthropic credentials: set ANTHROPIC_API_KEY on the server (or run `ant auth login`).');
    }
    throw e;
  }
}

async function callOpenAiCompatible(req: LlmRequest): Promise<LlmResult> {
  const base = (req.provider === 'custom' ? req.url : process.env.OPENAI_BASE_URL) || 'https://api.openai.com/v1';
  const token = req.token || process.env.OPENAI_API_KEY;
  if (!token && req.provider === 'openai') throw new LlmUnavailableError('No OpenAI key: set OPENAI_API_KEY on the server.');
  const messages = [
    ...(req.system ? [{ role: 'system', content: req.system }] : []),
    { role: 'user', content: req.user },
  ];
  const res = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({
      model: req.model,
      messages,
      ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Obj;
  if (!res.ok) throw new Error(`LLM request failed (${res.status}): ${asString((data.error as Obj)?.message ?? data.error ?? res.statusText)}`);
  const choice = Array.isArray(data.choices) ? (data.choices[0] as Obj) : undefined;
  const text = isObj(choice?.message) ? asString((choice.message as Obj).content) : '';
  return { text: text.trim(), model: asString(data.model ?? req.model), provider: req.provider, usage: data.usage as Obj };
}

/** Pull a JSON object out of a model reply (handles ```json fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.search(/[[{]/);
    const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}
