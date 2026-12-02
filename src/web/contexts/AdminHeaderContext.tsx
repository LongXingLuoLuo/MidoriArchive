import { createContext, useContext, useState, type ReactNode } from "react";
import type { AdminUser } from "@/shared/types";

const AdminHeaderUserContext = createContext<AdminUser | null>(null);
const AdminHeaderSetterContext = createContext<
  (user: AdminUser | null) => void
>(() => {});

export function AdminHeaderProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);

  return (
    <AdminHeaderSetterContext.Provider value={setUser}>
      <AdminHeaderUserContext.Provider value={user}>
        {children}
      </AdminHeaderUserContext.Provider>
    </AdminHeaderSetterContext.Provider>
  );
}

export function useAdminHeaderUser(): AdminUser | null {
  return useContext(AdminHeaderUserContext);
}

export function useSetAdminHeaderUser(): (user: AdminUser | null) => void {
  return useContext(AdminHeaderSetterContext);
}
