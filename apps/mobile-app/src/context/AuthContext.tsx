import React, { createContext, useContext, useState } from 'react';
import { AuthUser, DEFAULT_API_BASE_URL, Vehicle } from '../api/client';

interface AuthContextValue {
  apiBaseUrl: string;
  setApiBaseUrl: (url: string) => void;
  accessToken: string | null;
  user: AuthUser | null;
  vehicles: Vehicle[];
  setSession: (token: string, user: AuthUser) => void;
  setVehicles: (vehicles: Vehicle[]) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(DEFAULT_API_BASE_URL);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);

  const setSession = (token: string, nextUser: AuthUser) => {
    setAccessToken(token);
    setUser(nextUser);
  };

  const logout = () => {
    setAccessToken(null);
    setUser(null);
    setVehicles([]);
  };

  return (
    <AuthContext.Provider
      value={{
        apiBaseUrl,
        setApiBaseUrl,
        accessToken,
        user,
        vehicles,
        setSession,
        setVehicles,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
