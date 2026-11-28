import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, onSessionExpired, refreshSession, setToken, type Role, type User } from './api';
import { Spinner } from './ui';

interface AuthCtx {
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (...roles: Role[]) => boolean;
}

const Ctx = createContext<AuthCtx>(null!);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Tokens used to be kept in localStorage; drop any leftovers from older versions.
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    onSessionExpired(() => setUser(null));
    // Restore the session from the httpOnly refresh cookie (survives reloads and the PayU redirect).
    refreshSession().then((u) => {
      setUser(u);
      setReady(true);
    });
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api<{ accessToken: string; user: User }>('/auth/login', { method: 'POST', body: { email, password } });
    setToken(res.accessToken);
    setUser(res.user);
  };

  // Real logout: the server revokes the session, so the access token stops working everywhere at once.
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    setUser(null);
  };

  const can = (...roles: Role[]) => !!user && roles.includes(user.role);

  if (!ready) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  return <Ctx.Provider value={{ user, login, logout, can }}>{children}</Ctx.Provider>;
}
