'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { api, removeCookie } from '@foodmart/shared';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN';
}

interface AuthContextType {
  user: AdminUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let active = true;
    api
      .get<any>('/api/v1/auth/staff/me', { skipAuthRedirect: true })
      .then((res) => {
        if (!active) return;
        if (res?.success && res?.data?.role === 'ADMIN') {
          setUser({
            id: res.data.id,
            name: res.data.name || 'Admin User',
            email: res.data.email,
            role: 'ADMIN',
          });
          if (pathname === '/admin/login') {
            router.push('/admin');
          }
        } else {
          setUser(null);
          if (pathname !== '/admin/login') {
            router.push('/admin/login');
          }
        }
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        if (pathname !== '/admin/login') {
          router.push('/admin/login');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [pathname, router]);

  const login = async (email: string, password: string) => {
    const res: any = await api.post('/api/v1/auth/staff/login', { email, password });
    if (res.success && res.user && res.user.role === 'ADMIN') {
      removeCookie('admin_token');
      setUser({
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        role: res.user.role,
      });
      router.push('/admin');
    } else {
      throw new Error(res.message || 'Access denied or invalid credentials');
    }
  };

  const logout = () => {
    removeCookie('admin_token');
    setUser(null);
    api.post('/api/v1/auth/staff/logout', undefined, { skipAuthRedirect: true }).catch(() => {});
    router.push('/admin/login');
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
