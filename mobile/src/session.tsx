/**
 * Sessions on a phone, and the sign-in link that creates one.
 *
 * The app has no password and no Firebase dependency: a seller types their email,
 * the server mails `https://bizz.name.ng/verify/app?token=…`, and Android opens
 * that URL in this app because it is an App Link (see `intentFilters` in
 * `app.json`). The route `app/verify/app.tsx` receives the token, exchanges it for
 * a session token, and the token goes to **SecureStore** — Keychain on iOS,
 * EncryptedSharedPreferences on Android — never AsyncStorage, which is plain
 * files on disk.
 *
 * Three consequences worth stating:
 *
 *   - The token is single-use at the server. Re-opening a stale link fails
 *     politely rather than signing somebody in from a mail archive.
 *   - A 401 from any screen signs the user out. There is no "silently keep a dead
 *     session and show empty data" mode, which is how apps end up looking broken
 *     to the person whose token expired.
 *   - Signing out clears the token *and* the cached profile, so the next person to
 *     open the app does not see the last person's shop.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as SecureStore from "expo-secure-store";
import { api, ApiError, type AuthUser, type MeResponse } from "./api";

const TOKEN_KEY = "bizz.session.token";

type SessionState = {
  ready: boolean;
  token: string | null;
  user: AuthUser | null;
  me: MeResponse | null;
  /** Set while the deep link is being exchanged, so the UI can explain the wait. */
  exchanging: boolean;
  signIn: (sessionToken: string, user: AuthUser) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Called by `app/verify/app.tsx` with the token from the email link. */
  exchange: (magicToken: string) => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [exchanging, setExchanging] = useState(false);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const clear = useCallback(async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
    if (!mounted.current) return;
    setToken(null);
    setUser(null);
    setMe(null);
  }, []);

  const signIn = useCallback(async (sessionToken: string, nextUser: AuthUser) => {
    await SecureStore.setItemAsync(TOKEN_KEY, sessionToken);
    if (!mounted.current) return;
    setToken(sessionToken);
    setUser(nextUser);
    // The profile is fetched eagerly: the account screen is the first thing a
    // signed-in seller opens, and an empty frame there reads as "no shop".
    await api
      .me(sessionToken)
      .then((profile) => mounted.current && setMe(profile))
      .catch(() => undefined);
  }, []);

  const signOut = useCallback(async () => {
    if (token) await api.logout(token);
    await clear();
  }, [token, clear]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const profile = await api.me(token);
      if (mounted.current) {
        setMe(profile);
        setUser(profile.user);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) await clear();
    }
  }, [token, clear]);

  const exchange = useCallback(
    async (magicToken: string) => {
      setExchanging(true);
      try {
        const session = await api.exchangeMagicLink(magicToken);
        await signIn(session.sessionToken, session.user);
      } finally {
        if (mounted.current) setExchanging(false);
      }
    },
    [signIn],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
      if (cancelled) return;
      setToken(stored);
      setReady(true);
      if (stored) {
        try {
          const profile = await api.me(stored);
          if (cancelled) return;
          setMe(profile);
          setUser(profile.user);
        } catch (error) {
          // A token that no longer works is not an error worth showing: it is a
          // session that ended, and the app simply starts signed out.
          if (error instanceof ApiError && error.status === 401) {
            await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
            if (!cancelled) setToken(null);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<SessionState>(
    () => ({
      ready,
      token,
      user,
      me,
      exchanging,
      signIn,
      signOut,
      refresh,
      exchange,
    }),
    [ready, token, user, me, exchanging, signIn, signOut, refresh, exchange],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}
