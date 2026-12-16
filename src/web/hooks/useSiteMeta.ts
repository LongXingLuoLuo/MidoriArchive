import { useEffect, useSyncExternalStore } from "react";
import type { PublicMetaResponse } from "@/shared/types";
import { FALLBACK_PUBLIC_META, fetchPublicMeta } from "@/web/api/public";
import { syncDefaultTheme } from "@/web/hooks/useTheme";

let currentMeta: PublicMetaResponse = { ...FALLBACK_PUBLIC_META };
let hasLoaded = false;
let inflightPromise: Promise<PublicMetaResponse> | null = null;
let requestSeq = 0;
const listeners = new Set<() => void>();

function applyDocumentTitle(meta: PublicMetaResponse): void {
  if (typeof document === "undefined") return;
  const title = meta.subtitle.trim()
    ? `${meta.name} · ${meta.subtitle}`
    : meta.name;
  document.title = title;
}

function updateSiteMetaStore(next: PublicMetaResponse): void {
  const currentRecap = currentMeta.recapEntry;
  const nextRecap = next.recapEntry;
  const changed =
    currentMeta.name !== next.name ||
    currentMeta.subtitle !== next.subtitle ||
    currentMeta.streamerName !== next.streamerName ||
    currentMeta.streamerUid !== next.streamerUid ||
    currentMeta.streamerRoomId !== next.streamerRoomId ||
    currentMeta.defaultTheme !== next.defaultTheme ||
    currentMeta.disclaimer !== next.disclaimer ||
    currentMeta.repositoryUrl !== next.repositoryUrl ||
    currentMeta.timezone !== next.timezone ||
    currentMeta.phase !== next.phase ||
    currentRecap.visibilityMode !== nextRecap.visibilityMode ||
    currentRecap.windowStart !== nextRecap.windowStart ||
    currentRecap.windowEnd !== nextRecap.windowEnd ||
    currentRecap.isEntryVisible !== nextRecap.isEntryVisible ||
    currentRecap.defaultYear !== nextRecap.defaultYear ||
    currentRecap.availableYears.length !== nextRecap.availableYears.length ||
    currentRecap.availableYears.some((year, index) => year !== nextRecap.availableYears[index]);

  currentMeta = next;
  applyDocumentTitle(next);
  syncDefaultTheme(next.defaultTheme);

  if (changed) {
    listeners.forEach((listener) => listener());
  }
}

function getSiteMetaSnapshot(): PublicMetaResponse {
  return currentMeta;
}

function subscribeSiteMeta(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshSiteMeta(): Promise<PublicMetaResponse> {
  const seq = ++requestSeq;
  const promise = fetchPublicMeta()
    .then((meta) => {
      if (seq === requestSeq) {
        hasLoaded = true;
        updateSiteMetaStore(meta);
      }
      return currentMeta;
    })
    .catch(() => {
      // 请求失败时不标记 hasLoaded，保留当前快照以允许后续挂载或手动刷新重试
      return currentMeta;
    });
  inflightPromise = promise;
  try {
    return await promise;
  } finally {
    if (inflightPromise === promise) {
      inflightPromise = null;
    }
  }
}

function ensureSiteMetaLoaded(): void {
  if (hasLoaded || inflightPromise) return;
  void refreshSiteMeta();
}

export function useSiteMeta(): PublicMetaResponse {
  const meta = useSyncExternalStore(
    subscribeSiteMeta,
    getSiteMetaSnapshot,
    () => FALLBACK_PUBLIC_META,
  );

  useEffect(() => {
    ensureSiteMetaLoaded();
  }, []);

  return meta;
}
