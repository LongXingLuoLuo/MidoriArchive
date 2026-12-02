import { useCallback, useEffect, useState } from "react";
import type { PublicWorkDetailDto } from "@/shared/types";
import {
  fetchPublicWorkDetail,
  isAbortError,
  PublicApiError,
} from "@/web/api/public";

export interface UsePublicWorkDetailResult {
  detail: PublicWorkDetailDto | null;
  loading: boolean;
  notFound: boolean;
  error: string | null;
  retry: () => void;
}

interface DetailState {
  slug: string | null;
  detail: PublicWorkDetailDto | null;
  loading: boolean;
  notFound: boolean;
  error: string | null;
}

export function usePublicWorkDetail(
  slug: string | null,
): UsePublicWorkDetailResult {
  const [state, setState] = useState<DetailState>({
    slug: null,
    detail: null,
    loading: false,
    notFound: false,
    error: null,
  });
  const [reloadTick, setReloadTick] = useState(0);
  const retry = useCallback(() => setReloadTick((tick) => tick + 1), []);

  useEffect(() => {
    if (!slug) {
      setState({
        slug: null,
        detail: null,
        loading: false,
        notFound: false,
        error: null,
      });
      return;
    }

    const controller = new AbortController();
    setState({ slug, detail: null, loading: true, notFound: false, error: null });

    fetchPublicWorkDetail(slug, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        setState({ slug, detail, loading: false, notFound: false, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        const notFound = err instanceof PublicApiError && err.status === 404;
        setState({
          slug,
          detail: null,
          loading: false,
          notFound,
          error: notFound
            ? null
            : err instanceof Error && err.message
              ? err.message
              : "作品详情加载失败，请稍后重试。",
        });
      });

    return () => controller.abort();
  }, [slug, reloadTick]);

  if (!slug) {
    return { detail: null, loading: false, notFound: false, error: null, retry };
  }
  if (state.slug !== slug) {
    return { detail: null, loading: true, notFound: false, error: null, retry };
  }
  return {
    detail: state.detail,
    loading: state.loading,
    notFound: state.notFound,
    error: state.error,
    retry,
  };
}
