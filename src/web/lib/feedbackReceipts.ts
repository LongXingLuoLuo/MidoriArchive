import { SUGGESTION_TYPE_VALUES, type SuggestionType } from "@/shared/types";

export const FEEDBACK_RECEIPTS_STORAGE_KEY = "midori:feedback-receipts";
export const FEEDBACK_SUBMITTER_STORAGE_KEY = "midori:feedback-submitter";
export const FEEDBACK_RECEIPTS_CHANGED_EVENT = "midori:feedback-receipts-changed";
const MAX_STORED_RECEIPTS = 30;

export interface StoredFeedbackReceipt {
  id: string;
  receiptToken: string;
  type: SuggestionType;
  contextLabel: string;
  summaryPreview: string;
  createdAt: string;
}

export interface SavedFeedbackSubmitter {
  name: string;
  uid: string;
}

function getLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function notifyReceiptsChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(FEEDBACK_RECEIPTS_CHANGED_EVENT));
  } catch {
    // ignore
  }
}

function isSuggestionType(value: unknown): value is SuggestionType {
  return (
    typeof value === "string" &&
    (SUGGESTION_TYPE_VALUES as readonly string[]).includes(value)
  );
}

function isStoredFeedbackReceipt(
  value: unknown,
): value is StoredFeedbackReceipt {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    record.id.trim().length > 0 &&
    typeof record.receiptToken === "string" &&
    record.receiptToken.trim().length > 0 &&
    isSuggestionType(record.type) &&
    typeof record.contextLabel === "string" &&
    typeof record.summaryPreview === "string" &&
    typeof record.createdAt === "string"
  );
}

function writeReceipts(items: StoredFeedbackReceipt[]): StoredFeedbackReceipt[] {
  const capped = items.slice(0, MAX_STORED_RECEIPTS);
  const storage = getLocalStorage();
  if (storage) {
    try {
      storage.setItem(FEEDBACK_RECEIPTS_STORAGE_KEY, JSON.stringify(capped));
    } catch {
      // ignore storage quota errors
    }
  }
  notifyReceiptsChanged();
  return capped;
}

export function loadFeedbackReceipts(): StoredFeedbackReceipt[] {
  const storage = getLocalStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(FEEDBACK_RECEIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isStoredFeedbackReceipt)
      .slice(0, MAX_STORED_RECEIPTS);
  } catch {
    return [];
  }
}

export function saveFeedbackReceipt(
  receipt: StoredFeedbackReceipt,
): StoredFeedbackReceipt[] {
  const existing = loadFeedbackReceipts();
  const next = [
    receipt,
    ...existing.filter((item) => item.id !== receipt.id),
  ].slice(0, MAX_STORED_RECEIPTS);
  return writeReceipts(next);
}

export function removeFeedbackReceipt(id: string): StoredFeedbackReceipt[] {
  const existing = loadFeedbackReceipts();
  const next = existing.filter((item) => item.id !== id);
  return writeReceipts(next);
}

export function clearFeedbackReceipts(): StoredFeedbackReceipt[] {
  const storage = getLocalStorage();
  if (storage) {
    try {
      storage.removeItem(FEEDBACK_RECEIPTS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  notifyReceiptsChanged();
  return [];
}

export function loadSavedSubmitter(): SavedFeedbackSubmitter {
  const storage = getLocalStorage();
  if (!storage) return { name: "", uid: "" };
  try {
    const raw = storage.getItem(FEEDBACK_SUBMITTER_STORAGE_KEY);
    if (!raw) return { name: "", uid: "" };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { name: "", uid: "" };
    const record = parsed as Record<string, unknown>;
    return {
      name: typeof record.name === "string" ? record.name : "",
      uid: typeof record.uid === "string" ? record.uid : "",
    };
  } catch {
    return { name: "", uid: "" };
  }
}

export function saveSubmitter(submitter: SavedFeedbackSubmitter): void {
  const storage = getLocalStorage();
  if (!storage) return;
  const name = submitter.name.trim();
  const uid = submitter.uid.trim();
  try {
    if (!name && !uid) {
      storage.removeItem(FEEDBACK_SUBMITTER_STORAGE_KEY);
      return;
    }
    storage.setItem(
      FEEDBACK_SUBMITTER_STORAGE_KEY,
      JSON.stringify({ name, uid }),
    );
  } catch {
    // ignore storage errors
  }
}
