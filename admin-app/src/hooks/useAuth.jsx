import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  authApi,
  getToken,
  getRefreshToken,
  setAuthTokens,
  clearAuthTokens,
} from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!getToken() && !getRefreshToken()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const me = await authApi.me();
      setUser(me);
      return me;
    } catch {
      clearAuthTokens();
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = async (email, password) => {
    const data = await authApi.login(email, password);
    if (data.user.role !== 'admin' && data.user.role !== 'vendor') {
      throw new Error('Admin or vendor account required');
    }
    setAuthTokens(data);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await authApi.logout();
    } catch {
      /* ignore */
    }
    clearAuthTokens();
    setUser(null);
  };

  const isAdmin = user?.role === 'admin';
  const isVendor = user?.role === 'vendor' || user?.role === 'admin';

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refresh, isAdmin, isVendor }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
