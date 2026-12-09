/**
 * Official Node/TypeScript client for the RoutMe messaging API.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export interface ViveOptions {
  /** API key from the dashboard. Defaults to process.env.VIVE_API_KEY. */
  apiKey?: string;
  /** API origin. Defaults to process.env.VIVE_BASE_URL or https://api.routme.io. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Defaults to 30_000. */
  timeoutMs?: number;
  /** Retries for 429 and 5xx. Defaults to 2. */
  maxRetries?: number;
  fetch?: typeof globalThis.fetch;
}

export type MessageStatus = "queued" | "sent" | "delivered" | "read" | "failed";

export interface Message {
  id: string;
  organizationId: string;
  appId: string;
  conversationId: string;
  direction: "inbound" | "outbound";
  kind: string;
  category: string;
  templateName: string;
  body: string;
  waMessageId: string;
  status: MessageStatus;
  error: string;
  createdAt: string;
}

export interface SendTextParams {
  to: string;
  text: string;
  /** Reuse a key to make a retry safe: the same key never sends twice. */
  idempotencyKey?: string;
}

export interface Button {
  /** Stable id echoed back on the reply webhook. Route on this, not the title. */
  id?: string;
  title: string;
}

export interface ListRow {
  id?: string;
  title: string;
  description?: string;
}

export interface ListSection {
  title?: string;
  rows: ListRow[];
}

export interface SendMediaParams {
  to: string;
  /** An https URL WhatsApp can fetch, or use mediaId for something already uploaded. */
  mediaUrl?: string;
  mediaId?: string;
  /** Allowed on image, video, and document only. */
  caption?: string;
  /** Document only. */
  filename?: string;
  replyTo?: string;
  idempotencyKey?: string;
}

export interface SendButtonsParams {
  to: string;
  text: string;
  buttons: Button[];
  header?: string;
  footer?: string;
  replyTo?: string;
  idempotencyKey?: string;
}

export interface SendListParams {
  to: string;
  text: string;
  sections: ListSection[];
  buttonText?: string;
  header?: string;
  footer?: string;
  replyTo?: string;
  idempotencyKey?: string;
}

export interface SendCTAParams {
  to: string;
  text: string;
  ctaUrl: string;
  ctaText?: string;
  header?: string;
  footer?: string;
  idempotencyKey?: string;
}

export interface SendLocationParams {
  to: string;
  latitude: number;
  longitude: number;
  locationName?: string;
  locationAddress?: string;
  idempotencyKey?: string;
}

export interface SendTemplateParams {
  to: string;
  templateName: string;
  templateLanguage?: string;
  templateParams?: string[];
  category?: string;
  idempotencyKey?: string;
}

/** Every non-2xx response from the API. */
export class ViveError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly fields: Record<string, string>;

  constructor(status: number, message: string, fields: Record<string, string> = {}, requestId?: string) {
    super(message);
    this.name = "ViveError";
    this.status = status;
    this.fields = fields;
    this.code = fields.reason;
    this.requestId = requestId;
  }

  /** Retrying this exact request may succeed. */
  get retryable(): boolean {
    return this.status === 429 || this.status >= 500;
  }
}

export class ViveAuthError extends ViveError {}
export class ViveRateLimitError extends ViveError {}
export class ViveValidationError extends ViveError {}

interface Envelope<T> {
  success: boolean;
  message?: string;
  errors?: Record<string, string>;
  data: T;
}

const DEFAULT_BASE_URL = "https://api.routme.io";

export class Vive {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: ViveOptions = {}) {
    const apiKey = options.apiKey ?? process.env.VIVE_API_KEY;
    if (!apiKey) {
      throw new Error("Vive: an API key is required — pass apiKey or set VIVE_API_KEY.");
    }
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? process.env.VIVE_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.fetchImpl = options.fetch ?? globalThis.fetch;

    if (!this.fetchImpl) {
      throw new Error("Vive: no fetch implementation available — pass one via options.fetch (Node 18+ has it built in).");
    }
  }

  /**
   * Send a free-form text message. WhatsApp only delivers these inside the 24-hour
   * service window, which opens when the contact messages you.
   */
  sendText(params: SendTextParams): Promise<Message> {
    const { idempotencyKey, ...body } = params;
    return this.post("/v1/messages", { ...body, type: "text" }, idempotencyKey);
  }

  /** Send an approved template. Works at any time, inside the window or outside it. */
  sendTemplate(params: SendTemplateParams): Promise<Message> {
    const { idempotencyKey, ...body } = params;
    return this.post("/v1/messages", { ...body, type: "template" }, idempotencyKey);
  }

  /** Send an image, video, audio clip, or document. */
  sendMedia(type: "image" | "video" | "audio" | "document" | "sticker", params: SendMediaParams): Promise<Message> {
    const { idempotencyKey, ...body } = params;
    return this.post("/v1/messages", { ...body, type }, idempotencyKey);
  }

  /** Up to three quick-reply buttons. The tapped button's id comes back on the webhook. */
  sendButtons(params: SendButtonsParams): Promise<Message> {
    const { idempotencyKey, ...body } = params;
    return this.post("/v1/messages", { ...body, type: "buttons" }, idempotencyKey);
  }

  /** A list picker — up to ten rows across all sections. */
  sendList(params: SendListParams): Promise<Message> {
    const { idempotencyKey, ...body } = params;
    return this.post("/v1/messages", { ...body, type: "list" }, idempotencyKey);
  }

  /** A message with a button that opens a URL. */
  sendCTA(params: SendCTAParams): Promise<Message> {
    const { idempotencyKey, ...body } = params;
    return this.post("/v1/messages", { ...body, type: "cta_url" }, idempotencyKey);
  }

  sendLocation(params: SendLocationParams): Promise<Message> {
    const { idempotencyKey, ...body } = params;
    return this.post("/v1/messages", { ...body, type: "location" }, idempotencyKey);
  }

  /** React to a message. Pass an empty emoji to remove the reaction. */
  react(to: string, reactTo: string, emoji: string): Promise<Message> {
    return this.post("/v1/messages", { to, type: "reaction", reactTo, emoji });
  }

  private async post<T>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
    let lastError: ViveError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) await sleep(backoffMs(attempt));

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(this.baseUrl + path, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            "User-Agent": "vive-node/1.1",
            ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        const envelope = (await res.json().catch(() => null)) as Envelope<T> | null;
        if (res.ok && envelope?.success !== false) {
          return envelope!.data;
        }

        const error = toError(res.status, envelope, res.headers.get("x-request-id") ?? undefined);
        if (!error.retryable || attempt === this.maxRetries) throw error;
        lastError = error;
      } catch (err) {
        if (err instanceof ViveError) {
          if (!err.retryable || attempt === this.maxRetries) throw err;
          lastError = err;
          continue;
        }
        // Network failure or timeout — retry, then surface it.
        if (attempt === this.maxRetries) {
          throw new ViveError(0, `Vive: request failed — ${(err as Error).message}`);
        }
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError ?? new ViveError(0, "Vive: request failed");
  }
}

function toError(status: number, envelope: Envelope<unknown> | null, requestId?: string): ViveError {
  const message = envelope?.message || `Vive: request failed with status ${status}`;
  const fields = envelope?.errors ?? {};
  switch (true) {
    case status === 401 || status === 403:
      return new ViveAuthError(status, message, fields, requestId);
    case status === 429:
      return new ViveRateLimitError(status, message, fields, requestId);
    case status >= 400 && status < 500:
      return new ViveValidationError(status, message, fields, requestId);
    default:
      return new ViveError(status, message, fields, requestId);
  }
}

function backoffMs(attempt: number): number {
  const base = Math.min(1000 * 2 ** (attempt - 1), 8000);
  return base + Math.floor(Math.random() * 250);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Verify the X-Vive-Signature header on an incoming webhook.
 *
 * Pass the raw request body — a re-serialized JSON object produces different bytes and
 * will not match. Comparison is constant-time.
 */
export function verifyWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  signingSecret: string,
): boolean {
  if (!signatureHeader || !signingSecret) return false;

  const expected = "sha256=" + createHmac("sha256", signingSecret).update(rawBody).digest("hex");
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface WebhookEvent<T = unknown> {
  event: string;
  data: T;
}

/** Verify and parse a webhook in one call. Throws if the signature does not match. */
export function parseWebhook<T = unknown>(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  signingSecret: string,
): WebhookEvent<T> {
  if (!verifyWebhookSignature(rawBody, signatureHeader, signingSecret)) {
    throw new ViveError(400, "Vive: webhook signature verification failed");
  }
  return JSON.parse(rawBody.toString()) as WebhookEvent<T>;
}

export default Vive;
