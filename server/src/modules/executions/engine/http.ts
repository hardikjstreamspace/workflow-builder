import { asString, isObj, type Obj } from './utils';

export interface HttpRequestSpec {
  method: string;
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, unknown>;
  /** Already-encoded body or a JSON value. */
  body?: unknown;
  bodyType?: 'json' | 'form' | 'multipart' | 'raw' | 'none';
  rawContentType?: string;
  timeoutMs?: number;
  followRedirects?: boolean;
  responseFormat?: 'autodetect' | 'json' | 'text' | 'file';
}

export interface HttpResponse {
  statusCode: number;
  statusMessage: string;
  headers: Record<string, string>;
  body: unknown;
  /** Set for binary responses (`responseFormat: file`). */
  binary?: { data: string; mimeType: string };
}

export class HttpError extends Error {
  constructor(
    message: string,
    public readonly response?: HttpResponse,
  ) {
    super(message);
  }
}

export function buildUrl(url: string, query?: Record<string, unknown>): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL "${url}"`);
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error(`Only http(s) URLs are supported, got "${parsed.protocol}"`);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => parsed.searchParams.append(k, asString(x)));
    else parsed.searchParams.set(k, asString(v));
  }
  return parsed.toString();
}

export async function sendHttp(spec: HttpRequestSpec): Promise<HttpResponse> {
  const method = (spec.method || 'GET').toUpperCase();
  const headers: Record<string, string> = { ...(spec.headers ?? {}) };
  const lower = Object.fromEntries(Object.keys(headers).map((k) => [k.toLowerCase(), k]));
  let body: BodyInit | undefined;

  if (method !== 'GET' && method !== 'HEAD' && spec.bodyType && spec.bodyType !== 'none' && spec.body !== undefined) {
    if (spec.bodyType === 'json') {
      body = typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body);
      if (!lower['content-type']) headers['Content-Type'] = 'application/json';
    } else if (spec.bodyType === 'form') {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(isObj(spec.body) ? spec.body : {})) params.append(k, asString(v));
      body = params;
    } else if (spec.bodyType === 'multipart') {
      const form = new FormData();
      for (const [k, v] of Object.entries(isObj(spec.body) ? spec.body : {})) form.append(k, asString(v));
      body = form;
    } else {
      body = asString(spec.body);
      if (spec.rawContentType && !lower['content-type']) headers['Content-Type'] = spec.rawContentType;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), spec.timeoutMs ?? 30000);
  let res: Response;
  try {
    res = await fetch(buildUrl(spec.url, spec.query), {
      method,
      headers,
      body,
      redirect: spec.followRedirects === false ? 'manual' : 'follow',
      signal: controller.signal,
    });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    if (err.name === 'AbortError') throw new HttpError(`Request timed out after ${spec.timeoutMs ?? 30000} ms`);
    throw new HttpError(`Request failed: ${err.cause?.message ?? err.cause?.code ?? err.message}`);
  } finally {
    clearTimeout(timer);
  }

  const resHeaders: Record<string, string> = {};
  res.headers.forEach((v, k) => (resHeaders[k] = v));
  const contentType = resHeaders['content-type'] ?? '';
  const format = spec.responseFormat ?? 'autodetect';
  let parsed: unknown;
  let binary: HttpResponse['binary'];

  if (format === 'file') {
    const buf = Buffer.from(await res.arrayBuffer());
    binary = { data: buf.toString('base64'), mimeType: contentType || 'application/octet-stream' };
    parsed = { size: buf.length, mimeType: binary.mimeType };
  } else {
    const text = await res.text();
    if (format === 'text') parsed = text;
    else if (format === 'json' || contentType.includes('json')) {
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        if (format === 'json') throw new HttpError('Response is not valid JSON');
        parsed = text;
      }
    } else parsed = text;
  }

  return { statusCode: res.status, statusMessage: res.statusText, headers: resHeaders, body: parsed, binary };
}

export function assertOk(response: HttpResponse): void {
  if (response.statusCode >= 400) {
    const detail = typeof response.body === 'string' ? response.body.slice(0, 300) : JSON.stringify(response.body)?.slice(0, 300);
    throw new HttpError(`Request failed with status ${response.statusCode} ${response.statusMessage}${detail ? `: ${detail}` : ''}`, response);
  }
}

/** Authorization group used by API Condition and MuleSoft nodes. */
export function authorizationHeaders(auth: unknown): Record<string, string> {
  if (!isObj(auth) || auth.type !== 'api-key' || !isObj(auth.config)) return {};
  const c = auth.config as Obj;
  if (c.type === 'basic') {
    return { Authorization: `Basic ${Buffer.from(`${asString(c.username)}:${asString(c.password)}`).toString('base64')}` };
  }
  if (c.type === 'custom') return c.header ? { [asString(c.header)]: asString(c.api_key) } : {};
  return { Authorization: `Bearer ${asString(c.api_key)}` };
}
