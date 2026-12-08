import { GoogleGenAI, type Schema } from "@google/genai";

export const GEMINI_TEXT_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
export const GEMINI_EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2";
export const EMBEDDING_DIMENSIONS = 768;

export class GeminiApiError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "GeminiApiError";
    this.status = status;
  }
}

function resolveApiKey(kind: "text" | "embedding" = "text"): string {
  const key =
    kind === "embedding"
      ? process.env.GEMINI_API_KEY || process.env.EMBEDDING_API_KEY || process.env.LLM_API_KEY
      : process.env.GEMINI_API_KEY || process.env.LLM_API_KEY;

  if (!key || !key.trim()) {
    throw new GeminiApiError(
      "AI features require a GEMINI_API_KEY. Please add GEMINI_API_KEY in Settings > Secrets and retry.",
      503
    );
  }
  return key.trim();
}

export function getGeminiClient(kind: "text" | "embedding" = "text"): GoogleGenAI {
  const apiKey = resolveApiKey(kind);
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function getErrorStatus(err: unknown): number {
  if (err && typeof err === "object") {
    const maybe = err as { status?: number; code?: number; statusCode?: number };
    if (typeof maybe.status === "number") return maybe.status;
    if (typeof maybe.statusCode === "number") return maybe.statusCode;
    if (typeof maybe.code === "number") return maybe.code;
  }
  return 500;
}

function mapGeminiError(err: unknown): GeminiApiError {
  if (err instanceof GeminiApiError) return err;
  const status = getErrorStatus(err);
  const rawMessage = err instanceof Error ? err.message : "AI request failed.";

  if (status === 401 || status === 403 || /api key|permission|unauthenticated|forbidden/i.test(rawMessage)) {
    return new GeminiApiError(
      "AI service rejected the API key or lacked permission. Verify GEMINI_API_KEY in Settings > Secrets.",
      403
    );
  }
  if (status === 429 || /rate limit|quota|resource exhausted/i.test(rawMessage)) {
    return new GeminiApiError(
      "AI service is temporarily busy due to rate limits. Please wait a moment and try again.",
      429
    );
  }
  if (status === 404 || /not found|model/i.test(rawMessage)) {
    return new GeminiApiError(`AI model error: ${rawMessage}`, 502);
  }
  if (status === 400) {
    return new GeminiApiError(`AI request could not be processed: ${rawMessage}`, 400);
  }
  return new GeminiApiError(rawMessage || "Unexpected AI service error.", status >= 400 && status < 600 ? status : 500);
}

export async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = getErrorStatus(err);
      const isTransient = status === 429 || status === 503 || status === 502;
      if (!isTransient || attempt === maxAttempts - 1) {
        throw mapGeminiError(err);
      }
      const delayMs = 800 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw mapGeminiError(lastError);
}

export async function embedTexts768(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ai = getGeminiClient("embedding");
  const normalized = texts.map((t) => (t.trim() ? t.trim().slice(0, 4000) : "YALI alumni member"));

  return withGeminiRetry(async () => {
    const response = await ai.models.embedContent({
      model: GEMINI_EMBEDDING_MODEL,
      contents: normalized,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });
    const vectors = (response.embeddings ?? []).map((item) => item.values ?? []);
    if (vectors.length !== normalized.length) {
      throw new GeminiApiError("Embedding service returned an unexpected vector count.", 502);
    }
    return vectors;
  });
}

export async function generateStructuredJson<T>({
  prompt,
  systemInstruction,
  responseSchema,
}: {
  prompt: string;
  systemInstruction: string;
  responseSchema: Schema;
}): Promise<T> {
  const ai = getGeminiClient("text");

  return withGeminiRetry(async () => {
    const response = await ai.models.generateContent({
      model: GEMINI_TEXT_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new GeminiApiError("AI service returned an empty response.", 502);
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new GeminiApiError("AI service returned an invalid structured response.", 502);
    }
  });
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
