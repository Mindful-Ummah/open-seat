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

/** Where the server's /api/callback sends a phone sign-in back to (the app's own link scheme). */
const MOBILE_RETURN_URL = "open-seat-mobile://auth";

/** Query parameters of a returned link (React Native's URL support is partial, so parse by hand). */
function queryParams(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const query = url.split("?")[1]?.split("#")[0] ?? "";
  for (const pair of query.split("&")) {
    if (!pair) continue;
    const [k, v = ""] = pair.split("=");
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, " "));
    } catch {
      /* skip a malformed pair */
    }
  }
  return out;
}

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
  /** The device's own town (Apple/Google reverse geocoding on the phone), once location is known. */
  placeName: string | null;
  locationLoading: boolean;
  requestLocation: () => Promise<Coords | null>;
  loginDemo: (persona: DemoLoginInputPersona) => Promise<void>;
  /** Email + password sign-in. */
  loginWithPassword: (email: string, password: string) => Promise<void>;
  /** Creates an email + password account and signs in; the person then fills in "A few details". */
  register: (input: { firstName: string; lastName?: string; email: string; password: string }) => Promise<void>;
  /** Whether OIDC sign-in is available (from build env or backend /api/mobile-auth/config). */
  replitSignInAvailable: boolean;
  /** Whether one-tap demo accounts are enabled on the server. */
  demoLoginEnabled: boolean;
  /** Real sign-in via OpenID Connect + PKCE. Resolves false if the person closed the sign-in sheet. */
  loginWithReplit: () => Promise<boolean>;
  logout: () => Promise<void>;
  /** Permanently deletes the signed-in account and clears the local session. */
  deleteAccount: () => Promise<void>;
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
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [locationLoading, setLocationLoading] = useState<boolean>(false);
  const [oidcClientId, setOidcClientId] = useState<string | null>(BUILD_REPLIT_CLIENT_ID);
  const [oidcIssuer, setOidcIssuer] = useState<string>(DEFAULT_ISSUER);
  const [demoLoginEnabled, setDemoLoginEnabled] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`${getApiBase()}/api/mobile-auth/config`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          clientId?: string | null;
          issuer?: string | null;
          demoLoginEnabled?: boolean;
        };
        if (!active) return;
        if (!BUILD_REPLIT_CLIENT_ID && data.clientId) setOidcClientId(data.clientId);
        if (data.issuer) setOidcIssuer(data.issuer);
        if (typeof data.demoLoginEnabled === "boolean") setDemoLoginEnabled(data.demoLoginEnabled);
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

  /** Reads the position (rounded to about 1 km) and names the town, on the phone itself. */
  const locate = useCallback(async (): Promise<Coords | null> => {
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 }).catch(() => null)) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    const next: Coords = {
      lat: Math.round(pos.coords.latitude * 100) / 100,
      lng: Math.round(pos.coords.longitude * 100) / 100,
    };
    setCoords(next);
    Location.reverseGeocodeAsync({ latitude: next.lat, longitude: next.lng })
      .then(([place]) => {
        const name = place?.city || place?.subregion || place?.district || place?.region || null;
        if (name) setPlaceName(name);
      })
      .catch(() => undefined);
    return next;
  }, []);

  const requestLocation = useCallback(async (): Promise<Coords | null> => {
    setLocationLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return null;
      return await locate();
    } catch {
      return null;
    } finally {
      setLocationLoading(false);
    }
  }, [locate]);

  // Location already allowed (from an earlier visit): use it straight away, with no prompt
  useEffect(() => {
    void (async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status === "granted") await locate();
      } catch {
        /* stay on the saved city */
      }
    })();
  }, [locate]);

  /** Email + password: the server answers like demo-login, with a session token for the app. */
  const passwordAuth = useCallback(
    async (path: "register" | "password-login", body: Record<string, string>) => {
      const res = await fetch(`${getApiBase()}/api/auth/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
      if (!res) throw new Error("Could not reach Open Seat. Check your connection and try again.");
      const data = (await res.json().catch(() => null)) as { token?: string; error?: string } | null;
      if (!res.ok || !data?.token) throw new Error(data?.error ?? "Could not sign in. Please try again.");
      const old = inMemoryToken;
      inMemoryToken = data.token;
      setToken(data.token);
      await AsyncStorage.setItem(TOKEN_KEY, data.token);
      if (old && old !== data.token) {
        // End the previous session on the server too (e.g. a demo account)
        void fetch(`${getApiBase()}/api/mobile-auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${old}` } }).catch(() => undefined);
      }
      await queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const loginWithPassword = useCallback(
    (email: string, password: string) => passwordAuth("password-login", { email: email.trim(), password }),
    [passwordAuth],
  );

  const register = useCallback(
    (input: { firstName: string; lastName?: string; email: string; password: string }) =>
      passwordAuth("register", {
        firstName: input.firstName.trim(),
        lastName: (input.lastName ?? "").trim(),
        email: input.email.trim(),
        password: input.password,
      }),
    [passwordAuth],
  );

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
    // Replit only returns to addresses on the app's own web domain, the same callback the website uses.
    // The server sees the "mobile." state and hands the code straight back to the app (MOBILE_RETURN_URL).
    // The code is useless without this phone's PKCE verifier, which never leaves the app.
    const redirectUri = `${getApiBase()}/api/callback`;
    const nonce = Crypto.randomUUID();
    const request = new AuthSession.AuthRequest({
      clientId,
      redirectUri,
      scopes: ["openid", "email", "profile", "offline_access"],
      usePKCE: true,
      state: `mobile.${Crypto.randomUUID().replace(/-/g, "")}`,
      prompt: AuthSession.Prompt.Login,
      extraParams: { nonce },
    });
    const authUrl = await request.makeAuthUrlAsync(discovery);
    const result = await WebBrowser.openAuthSessionAsync(authUrl, MOBILE_RETURN_URL);
    if (result.type !== "success") return false;
    const params = queryParams(result.url);
    if (params.error) throw new Error(params.error_description || "Replit sign-in was cancelled or refused.");
    const code = params.code;
    const state = params.state;
    if (!code || !request.codeVerifier || !state || state !== request.state) {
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

  const deleteAccount = useCallback(async () => {
    const base = getApiBase();
    const res = await fetch(`${base}/api/auth/account`, {
      method: "DELETE",
      headers: inMemoryToken ? { Authorization: `Bearer ${inMemoryToken}` } : {},
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error ?? "Could not delete your account. Please try again.");
    }
    inMemoryToken = null;
    setToken(null);
    await AsyncStorage.removeItem(TOKEN_KEY);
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
        placeName,
        locationLoading,
        requestLocation,
        loginDemo,
        loginWithPassword,
        register,
        replitSignInAvailable: Boolean(oidcClientId),
        demoLoginEnabled,
        loginWithReplit,
        logout,
        deleteAccount,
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
