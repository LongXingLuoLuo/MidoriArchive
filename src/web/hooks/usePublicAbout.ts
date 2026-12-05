import { useCallback, useEffect, useState } from "react";
import type { PublicAboutDto } from "@/shared/types";
import { FALLBACK_PUBLIC_ABOUT, fetchPublicAbout, isAbortError } from "@/web/api/public";

export function usePublicAbout() {
  const [data, setData] = useState<PublicAboutDto>(FALLBACK_PUBLIC_ABOUT);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);

    fetchPublicAbout(controller.signal)
      .then((res) => {
        setData(res);
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  const reload = useCallback(() => {
    setReloadTick((n) => n + 1);
  }, []);

  return { data, loading, loadFailed, reload };
}
