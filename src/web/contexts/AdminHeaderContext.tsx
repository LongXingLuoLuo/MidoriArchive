import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import type { AdminUser } from "@/shared/types";

export type AdminHeaderLogoutHandler = () => Promise<void> | void;

const AdminHeaderUserContext = createContext<AdminUser | null>(null);
const AdminHeaderSetterContext = createContext<
  (user: AdminUser | null) => void
>(() => {});
const AdminHeaderLogoutContext = createContext<AdminHeaderLogoutHandler | null>(
  null,
);
const AdminHeaderLogoutSetterContext = createContext<
  (handler: AdminHeaderLogoutHandler | null) => void
>(() => {});

export function AdminHeaderProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [onLogout, setOnLogoutState] =
    useState<AdminHeaderLogoutHandler | null>(null);

  const setOnLogout = useCallback(
    (handler: AdminHeaderLogoutHandler | null) => {
      setOnLogoutState(() => handler);
    },
    [],
  );

  return (
    <AdminHeaderSetterContext.Provider value={setUser}>
      <AdminHeaderLogoutSetterContext.Provider value={setOnLogout}>
        <AdminHeaderUserContext.Provider value={user}>
          <AdminHeaderLogoutContext.Provider value={onLogout}>
            {children}
          </AdminHeaderLogoutContext.Provider>
        </AdminHeaderUserContext.Provider>
      </AdminHeaderLogoutSetterContext.Provider>
    </AdminHeaderSetterContext.Provider>
  );
}

export function useAdminHeaderUser(): AdminUser | null {
  return useContext(AdminHeaderUserContext);
}

export function useSetAdminHeaderUser(): (user: AdminUser | null) => void {
  return useContext(AdminHeaderSetterContext);
}

export function useAdminHeaderLogout(): AdminHeaderLogoutHandler | null {
  return useContext(AdminHeaderLogoutContext);
}

export function useSetAdminHeaderLogout(): (
  handler: AdminHeaderLogoutHandler | null,
) => void {
  return useContext(AdminHeaderLogoutSetterContext);
}
