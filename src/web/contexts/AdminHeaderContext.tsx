import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AdminUser } from "@/shared/types";
import { AdminApiError, getAuthSession, logoutAdmin } from "@/web/api/admin";
import { toast } from "@/web/components/ui";

export type AdminHeaderLogoutHandler = () => Promise<void> | void;

type AdminSession = {
  user: AdminUser | null;
  loading: boolean;
  refreshSession: () => Promise<AdminUser | null>;
  setUser: (user: AdminUser | null) => void;
  logout: () => Promise<void>;
};

type AdminEditMode = {
  canEdit: boolean;
  editMode: boolean;
  setEditMode: (next: boolean) => void;
  toggleEditMode: () => void;
};

const EDIT_MODE_KEY = "midori:admin-edit-mode";
const AdminSessionContext = createContext<AdminSession>({
  user: null,
  loading: true,
  refreshSession: async () => null,
  setUser: () => {},
  logout: async () => {},
});
const AdminEditModeContext = createContext<AdminEditMode>({
  canEdit: false,
  editMode: false,
  setEditMode: () => {},
  toggleEditMode: () => {},
});
const AdminHeaderLogoutSetterContext = createContext<
  (handler: AdminHeaderLogoutHandler | null) => void
>(() => {});

export function AdminHeaderProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [editModeRaw, setEditModeRaw] = useState(() => {
    try {
      return localStorage.getItem(EDIT_MODE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [onLogout, setOnLogoutState] =
    useState<AdminHeaderLogoutHandler | null>(null);
  const version = useRef(0);

  const setUser = useCallback((next: AdminUser | null) => {
    version.current += 1;
    setUserState(next);
    setLoading(false);
  }, []);

  const requestSession = useCallback(async (signal?: AbortSignal) => {
    const requestVersion = ++version.current;
    setLoading(true);
    try {
      const next = await getAuthSession(signal);
      if (!signal?.aborted && requestVersion === version.current) {
        setUserState(next);
      }
      return next;
    } finally {
      if (!signal?.aborted && requestVersion === version.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void requestSession(controller.signal).catch(() => {});
    return () => controller.abort();
  }, [requestSession]);

  const refreshSession = useCallback(() => requestSession(), [requestSession]);
  const setOnLogout = useCallback((handler: AdminHeaderLogoutHandler | null) => {
    setOnLogoutState(() => handler);
  }, []);
  const logout = useCallback(async () => {
    try {
      try {
        await logoutAdmin();
      } catch (err) {
        if (!(err instanceof AdminApiError && err.status === 401)) throw err;
      }
      setUser(null);
      toast.success("已退出管理后台", { id: "admin-logout" });
      await onLogout?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "退出登录失败");
    }
  }, [onLogout, setUser]);

  const setEditMode = useCallback((next: boolean) => {
    setEditModeRaw(next);
    try {
      localStorage.setItem(EDIT_MODE_KEY, String(next));
    } catch {
      // Storage may be unavailable in private browsing or restricted contexts.
    }
  }, []);
  const toggleEditMode = useCallback(() => {
    setEditMode(!editModeRaw);
  }, [editModeRaw, setEditMode]);

  return (
    <AdminSessionContext.Provider value={{ user, loading, refreshSession, setUser, logout }}>
      <AdminEditModeContext.Provider
        value={{ canEdit: Boolean(user), editMode: Boolean(user && editModeRaw), setEditMode, toggleEditMode }}
      >
        <AdminHeaderLogoutSetterContext.Provider value={setOnLogout}>
          {children}
        </AdminHeaderLogoutSetterContext.Provider>
      </AdminEditModeContext.Provider>
    </AdminSessionContext.Provider>
  );
}

export function useAdminSession(): AdminSession {
  return useContext(AdminSessionContext);
}

export function useAdminEditMode(): AdminEditMode {
  return useContext(AdminEditModeContext);
}

export function useAdminHeaderUser(): AdminUser | null {
  return useAdminSession().user;
}

export function useSetAdminHeaderUser(): (user: AdminUser | null) => void {
  return useAdminSession().setUser;
}

export function useAdminHeaderLogout(): AdminHeaderLogoutHandler | null {
  const { user, logout } = useAdminSession();
  return user ? logout : null;
}

export function useSetAdminHeaderLogout(): (
  handler: AdminHeaderLogoutHandler | null,
) => void {
  return useContext(AdminHeaderLogoutSetterContext);
}
