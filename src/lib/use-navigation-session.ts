"use client";

import { createContext, useEffect, useState } from "react";
import { ApiError, api } from "./api";
import { clearSession, onSessionChange, sessionToken } from "./browser-session";
import { readCurrentAccount } from "./current-account";

type Account = NonNullable<Awaited<ReturnType<typeof readCurrentAccount>>>;
type Session =
  | { kind: "guest" }
  | { kind: "checking"; token?: string }
  | { kind: "unavailable"; token: string }
  | { kind: "authenticated"; token: string; account: Account | null };

export const NavigationSessionContext = createContext<Session>({ kind: "checking" });

async function readNavigationAccount(token: string, signal: AbortSignal) {
  try {
    const account = await readCurrentAccount(token, AbortSignal.any([signal, AbortSignal.timeout(3500)]));
    return account ? { account } : undefined;
  } catch (error) {
    if (signal.aborted || (error instanceof ApiError && error.status === 401)) throw error;
    // A private ticket response can confirm the session while the profile read is unavailable.
    // It does not provide profile fields or privileged roles.
    const result = await api.get<{ tickets?: unknown }>("/v1/tickets?page=1&page_size=12", token, {
      cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!Array.isArray(result?.tickets)) throw new Error("Unexpected private ticket response");
    return { account: null };
  }
}

export function useNavigationSession(path: string): Session {
  const [session, setSession] = useState<Session>({ kind: "checking" });
  useEffect(() => {
    let pending: AbortController | undefined;
    function expire(token: string) {
      clearSession(token);
      if (/^\/(dashboard|admin|organizador)(\/|$)/.test(path)) window.location.replace("/login?expired=1");
    }

    function refresh() {
      pending?.abort();
      const token = sessionToken();
      if (!token) {
        setSession({ kind: "guest" });
        return;
      }
      const controller = new AbortController();
      pending = controller;
      const current = () => !controller.signal.aborted && sessionToken() === token;
      setSession(previous => "token" in previous && previous.token === token && previous.kind === "authenticated"
        ? previous : { kind: "checking", token });
      void readNavigationAccount(token, controller.signal).then(result => {
        if (!current()) return;
        if (result) setSession({ kind: "authenticated", token, account: result.account });
        else expire(token);
      }).catch(error => {
        if (!current()) return;
        if (error instanceof ApiError && error.status === 401) {
          expire(token);
          return;
        }
        setSession({ kind: "unavailable", token });
      });
    }
    const frame = requestAnimationFrame(refresh);
    const unsubscribe = onSessionChange(refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      pending?.abort();
      cancelAnimationFrame(frame);
      unsubscribe();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [path]);
  return session;
}
