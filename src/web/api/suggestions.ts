import type {
  SuggestionChallengeDto,
  SuggestionPayload,
  SuggestionReceiptDto,
  SuggestionReceiptQueryItem,
  SuggestionSubmitResponse,
  SuggestionType,
} from "@/shared/types";

export class SuggestionApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly challenge?: SuggestionChallengeDto;

  constructor(
    status: number,
    message: string,
    code?: string,
    challenge?: SuggestionChallengeDto,
  ) {
    super(message);
    this.name = "SuggestionApiError";
    this.status = status;
    this.code = code;
    this.challenge = challenge;
  }
}

export interface SubmitSuggestionRequest {
  type: SuggestionType;
  targetWorkId?: string | null;
  targetStreamId?: string | null;
  payload: SuggestionPayload;
  _hp?: "";
  elapsedMs?: number;
  turnstileToken?: string;
  challengeToken?: string;
  challengeAnswer?: string | number;
}

function isSuggestionChallengeDto(
  value: unknown,
): value is SuggestionChallengeDto {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (
    record.turnstileSiteKey !== null &&
    typeof record.turnstileSiteKey !== "string"
  ) {
    return false;
  }
  const math = record.mathChallenge;
  if (math === null) {
    return true;
  }
  if (!math || typeof math !== "object") return false;
  const mathRecord = math as Record<string, unknown>;
  return (
    typeof mathRecord.token === "string" &&
    typeof mathRecord.prompt === "string"
  );
}

export async function fetchSuggestionChallenge(
  signal?: AbortSignal,
): Promise<SuggestionChallengeDto> {
  const response = await fetch("/api/suggestions/challenge", {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | (Record<string, unknown> & { error?: string })
    | null;

  if (!response.ok || !isSuggestionChallengeDto(payload)) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `获取验证信息失败（${response.status}）`;
    throw new SuggestionApiError(response.status, message);
  }

  return payload;
}

export async function submitPublicSuggestion(
  input: SubmitSuggestionRequest,
  signal?: AbortSignal,
): Promise<SuggestionSubmitResponse> {
  const response = await fetch("/api/suggestions", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | (Record<string, unknown> & {
        ok?: boolean;
        error?: string;
        code?: string;
        challenge?: unknown;
      })
    | null;

  if (!response.ok || payload?.ok === false) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `提交失败（${response.status}）`;
    const code = typeof payload?.code === "string" ? payload.code : undefined;
    const challenge = isSuggestionChallengeDto(payload?.challenge)
      ? payload.challenge
      : undefined;
    throw new SuggestionApiError(response.status, message, code, challenge);
  }

  return payload as unknown as SuggestionSubmitResponse;
}

export async function fetchSuggestionReceipts(
  items: SuggestionReceiptQueryItem[],
  signal?: AbortSignal,
): Promise<SuggestionReceiptDto[]> {
  if (items.length === 0) return [];

  const response = await fetch("/api/suggestions/receipts", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ items }),
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        ok?: boolean;
        error?: string;
        items?: SuggestionReceiptDto[];
      }
    | null;

  if (!response.ok || payload?.ok === false) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `查询反馈记录失败（${response.status}）`;
    throw new SuggestionApiError(response.status, message);
  }

  return Array.isArray(payload?.items) ? payload.items : [];
}
