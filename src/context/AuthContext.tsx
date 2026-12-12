import React, { createContext, useContext, useState, useEffect } from 'react';
import type { User } from '../types';
import { apiFetch, setApiToken } from '../services/api';
import { normalizeDigits, normalizeEgyptMobile } from '../utils/validation';
import { requestNurserySetup } from '../utils/onboarding';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  register: (data: {
    name: string; city?: string; phone?: string; address?: string; planId: string;
    adminName: string; adminEmail: string; adminPhone?: string; adminPassword: string;
  }) => Promise<void>;
  switchMembership: (nurseryId: string, role: 'admin' | 'teacher' | 'parent' | 'driver') => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    try {
      const data = await apiFetch<{ user: User }>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
      setApiToken('');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const login = async (identifier: string, password: string) => {
    const trimmed = normalizeDigits(identifier).trim();
    const normalizedPhone = trimmed.includes('@') ? null : normalizeEgyptMobile(trimmed);
    const data = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: normalizedPhone ?? trimmed,
        ...(trimmed.includes('@') ? { email: trimmed.toLowerCase() } : { phone: normalizedPhone ?? trimmed }),
        password,
      }),
    });
    setApiToken(data.token);
    setUser(data.user);
  };

  const register = async (payload: {
    name: string; city?: string; phone?: string; address?: string; planId: string;
    adminName: string; adminEmail: string; adminPhone?: string; adminPassword: string;
  }) => {
    const data = await apiFetch<{ token: string; user: User; trialEndsAt?: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setApiToken(data.token);
    setUser(data.user);
    // The new manager lands in the guided setup flow.
    requestNurserySetup();
  };

  const switchMembership = async (nurseryId: string, role: 'admin' | 'teacher' | 'parent' | 'driver') => {
    const data = await apiFetch<{ token: string; activeMembership: User['activeMembership'] }>('/api/auth/switch-membership', {
      method: 'POST',
      body: JSON.stringify({ nurseryId, role }),
    });
    setApiToken(data.token);
    if (user) {
      setUser({
        ...user,
        activeMembership: data.activeMembership,
      });
    }
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setApiToken('');
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        switchMembership,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
