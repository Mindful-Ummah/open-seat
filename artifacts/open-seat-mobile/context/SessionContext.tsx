import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { useQueryClient } from "@tanstack/react-query";
import {
  setAuthTokenGetter,
  useGetCurrentUser,
  type DemoLoginInputPersona,
  type User,
} from "@workspace/api-client-react";

const TOKEN_KEY = "openseat_session_token";
const CITY_KEY = "openseat_city";

let inMemoryToken: string | null = null;
setAuthTokenGetter(() => inMemoryToken);

export interface Coords {
  lat: number;
  lng: number;
}

interface SessionContextValue {
  token: string | null;
  ready: boolean;
  user: User | null;
  needsOnboarding: boolean;
  isLoadingUser: boolean;
  city: string;
  setCity: (city: string) => void;
  coords: Coords | null;
  locationLoading: boolean;
  requestLocation: () => Promise<Coords | null>;
  loginDemo: (persona: DemoLoginInputPersona) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function getApiBase(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const domain = process.env.EXPO_PUBLIC_DOMAIN?.trim();
  return domain ? `https://${domain}` : "";
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean>(false);
  const [city, setCityState] = useState<string>("Toronto");
  const [coords, setCoords] = useState<Coords | null>(null);
  const [locationLoading, setLocationLoading] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedToken, savedCity] = await Promise.all([
          AsyncStorage.getItem(TOKEN_KEY),
          AsyncStorage.getItem(CITY_KEY),
        ]);
        if (!active) return;
        inMemoryToken = savedToken;
        setToken(savedToken);
        if (savedCity) setCityState(savedCity);
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const meQuery = useGetCurrentUser({
    query: {
      enabled: ready,
      retry: false,
    },
  });

  const setCity = useCallback((next: string) => {
    setCityState(next);
    void AsyncStorage.setItem(CITY_KEY, next);
  }, []);

  const requestLocation = useCallback(async (): Promise<Coords | null> => {
    setLocationLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return null;
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const next: Coords = {
        lat: Math.round(pos.coords.latitude * 100) / 100,
        lng: Math.round(pos.coords.longitude * 100) / 100,
      };
      setCoords(next);
      return next;
    } catch {
      return null;
    } finally {
      setLocationLoading(false);
    }
  }, []);

  const loginDemo = useCallback(
    async (persona: DemoLoginInputPersona) => {
      const base = getApiBase();
      const res = await fetch(`${base}/api/auth/demo-login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(inMemoryToken ? { Authorization: `Bearer ${inMemoryToken}` } : {}),
        },
        body: JSON.stringify({ persona }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "Could not sign in with demo account.");
      }
      const data = (await res.json()) as { token?: string };
      if (data.token) {
        inMemoryToken = data.token;
        setToken(data.token);
        await AsyncStorage.setItem(TOKEN_KEY, data.token);
      }
      await queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    const base = getApiBase();
    try {
      await fetch(`${base}/api/mobile-auth/logout`, {
        method: "POST",
        headers: inMemoryToken ? { Authorization: `Bearer ${inMemoryToken}` } : {},
      });
    } catch {
      // Clear local session even if offline
    }
    inMemoryToken = null;
    setToken(null);
    await AsyncStorage.removeItem(TOKEN_KEY);
    await queryClient.invalidateQueries();
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    await queryClient.invalidateQueries();
  }, [queryClient]);

  return (
    <SessionContext.Provider
      value={{
        token,
        ready,
        user: meQuery.data?.user ?? null,
        needsOnboarding: Boolean(meQuery.data?.needsOnboarding),
        isLoadingUser: !ready || meQuery.isLoading,
        city,
        setCity,
        coords,
        locationLoading,
        requestLocation,
        loginDemo,
        logout,
        refreshUser,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
