import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as AuthSession from "expo-auth-session";
import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import {
  setAuthTokenGetter,
  useGetCurrentUser,
  type DemoLoginInputPersona,
  type User,
} from "@workspace/api-client-react";
import { siteBase } from "@/lib/site";

const TOKEN_KEY = "openseat_session_token";
const CITY_KEY = "openseat_city";
const GUEST_GENDER_KEY = "openseat_guest_gender";

/** Signed out, the person says whether they're a brother or a sister, as on the website, so we show tables they may join. */
export type GuestGender = "brother" | "sister";

// Lets the sign-in browser hand control back to the app
WebBrowser.maybeCompleteAuthSession();

/** OpenID Connect sign-in config. Build-time EXPO_PUBLIC_REPL_ID is used when present, otherwise fetched from /api/mobile-auth/config. */
const BUILD_REPLIT_CLIENT_ID = process.env.EXPO_PUBLIC_REPL_ID?.trim() || null;
const DEFAULT_ISSUER = process.env.EXPO_PUBLIC_ISSUER_URL?.trim() || "https://replit.com/oidc";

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
  /** Signed out: the brother/sister choice. Signed in: the account's own. */
  viewerGender: GuestGender;
  setGuestGender: (g: GuestGender) => void;
  coords: Coords | null;
  locationLoading: boolean;
  requestLocation: () => Promise<Coords | null>;
  loginDemo: (persona: DemoLoginInputPersona) => Promise<void>;
  /** Whether OIDC sign-in is available (from build env or backend /api/mobile-auth/config). */
  replitSignInAvailable: boolean;
  /** Real sign-in via OpenID Connect + PKCE. Resolves false if the person closed the sign-in sheet. */
  loginWithReplit: () => Promise<boolean>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function getApiBase(): string {
  return siteBase();
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean>(false);
  const [city, setCityState] = useState<string>("Toronto");
  const [guestGender, setGuestGenderState] = useState<GuestGender>("brother");
  const [coords, setCoords] = useState<Coords | null>(null);
  const [locationLoading, setLocationLoading] = useState<boolean>(false);
  const [oidcClientId, setOidcClientId] = useState<string | null>(BUILD_REPLIT_CLIENT_ID);
  const [oidcIssuer, setOidcIssuer] = useState<string>(DEFAULT_ISSUER);

  useEffect(() => {
    if (BUILD_REPLIT_CLIENT_ID) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`${getApiBase()}/api/mobile-auth/config`);
        if (!res.ok) return;
        const data = (await res.json()) as { clientId?: string | null; issuer?: string | null };
        if (!active) return;
        if (data.clientId) setOidcClientId(data.clientId);
        if (data.issuer) setOidcIssuer(data.issuer);
      } catch {
        // Offline or server unavailable; loginWithReplit will retry on demand
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedToken, savedCity, savedGender] = await Promise.all([
          AsyncStorage.getItem(TOKEN_KEY),
          AsyncStorage.getItem(CITY_KEY),
          AsyncStorage.getItem(GUEST_GENDER_KEY),
        ]);
        if (!active) return;
        inMemoryToken = savedToken;
        setToken(savedToken);
        if (savedCity) setCityState(savedCity);
        if (savedGender === "brother" || savedGender === "sister") setGuestGenderState(savedGender);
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

  const setGuestGender = useCallback((next: GuestGender) => {
    setGuestGenderState(next);
    void AsyncStorage.setItem(GUEST_GENDER_KEY, next);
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

  const saveToken = useCallback(
    async (next: string) => {
      inMemoryToken = next;
      setToken(next);
      await AsyncStorage.setItem(TOKEN_KEY, next);
      await queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const loginWithReplit = useCallback(async (): Promise<boolean> => {
    let clientId = oidcClientId;
    let issuer = oidcIssuer;
    if (!clientId) {
      const cfgRes = await fetch(`${getApiBase()}/api/mobile-auth/config`).catch(() => null);
      if (cfgRes?.ok) {
        const cfg = (await cfgRes.json().catch(() => null)) as { clientId?: string | null; issuer?: string | null } | null;
        if (cfg?.clientId) {
          clientId = cfg.clientId;
          setOidcClientId(cfg.clientId);
        }
        if (cfg?.issuer) {
          issuer = cfg.issuer;
          setOidcIssuer(cfg.issuer);
        }
      }
    }
    if (!clientId) throw new Error("Sign-in is not configured on this server yet. Use a demo account or try again after publishing.");
    const discovery = await AuthSession.fetchDiscoveryAsync(issuer);
    const redirectUri = AuthSession.makeRedirectUri();
    const nonce = Crypto.randomUUID();
    const request = new AuthSession.AuthRequest({
      clientId,
      redirectUri,
      scopes: ["openid", "email", "profile", "offline_access"],
      usePKCE: true,
      prompt: AuthSession.Prompt.Login,
      extraParams: { nonce },
    });
    const result = await request.promptAsync(discovery);
    if (result.type !== "success") return false;
    const code = result.params.code;
    const state = result.params.state ?? request.state;
    if (!code || !request.codeVerifier || !state) {
      throw new Error("Sign-in didn't return a valid authorization code. Please try again.");
    }
    const res = await fetch(`${getApiBase()}/api/mobile-auth/token-exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, code_verifier: request.codeVerifier, redirect_uri: redirectUri, state, nonce }),
    });
    const data = (await res.json().catch(() => null)) as { token?: string; error?: string } | null;
    if (!res.ok || !data?.token) throw new Error(data?.error ?? "Could not finish signing in.");
    await saveToken(data.token);
    return true;
  }, [oidcClientId, oidcIssuer, saveToken]);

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
    // Drop everything cached for the last person (their seats, passes, gifts), then refetch as a guest
    await queryClient.resetQueries();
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
        viewerGender: meQuery.data?.user?.gender === "sister" ? "sister" : meQuery.data?.user?.gender === "brother" ? "brother" : guestGender,
        setGuestGender,
        coords,
        locationLoading,
        requestLocation,
        loginDemo,
        replitSignInAvailable: Boolean(oidcClientId),
        loginWithReplit,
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
