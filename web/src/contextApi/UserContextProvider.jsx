import { useCallback, useEffect, useRef, useState } from "react";
import { Contextprovider } from "./ContextProvider";
import baseUrl, { bootstrapSession } from "../app/ApiClient";
import { isCredentialFailure } from "../app/authRecovery";
import { BFF, clearLoginAttempt } from "../app/authNavigation";
function UserContextProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authState, setAuthState] = useState("loading");
  const generation = useRef(0);
  const reloadAuth = useCallback(async (signal) => {
    const current = ++generation.current;
    setLoading(true);
    setAuthState("loading");
    try {
      await bootstrapSession();
      const response = await baseUrl.get("/api/v1/user/me", {
        signal, redirectOnAuthFailure: window.location.pathname !== "/",
      });
      if (signal?.aborted || current !== generation.current) return;
      if (!response.data) throw new Error("User profile unavailable");
      if (BFF && (!response.data.id || typeof response.data.onboardingComplete !== "boolean")) {
        throw new Error("Invalid profile");
      }
      setUser(response.data);
      setAuthState("authenticated");
      clearLoginAttempt();
    } catch (e) {
      if (signal?.aborted || current !== generation.current) return;
      setUser(null);
      setAuthState(isCredentialFailure(e) ? "unauthenticated" : "unavailable");
    } finally {
      if (!signal?.aborted && current === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    reloadAuth(controller.signal);
    const sessionEnded = () => {
      setUser(null);
      setAuthState("unauthenticated");
      setLoading(false);
    };
    const signedOut = () => {
      generation.current++;
      controller.abort();
      setUser(null);
      setAuthState("signed-out");
      setLoading(false);
    };
    window.addEventListener("devsync:signed-out", signedOut);
    const restored = event => { if (event.persisted) reloadAuth(); };
    if (BFF) window.addEventListener("pageshow", restored);
    window.addEventListener("devsync:authentication-required", sessionEnded);
    return () => {
      controller.abort();
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("devsync:signed-out", signedOut);
      window.removeEventListener("devsync:authentication-required", sessionEnded);
    };
  }, [reloadAuth]);
  return (
    <Contextprovider.Provider value={{ user, setUser, loading, setLoading, authState, reloadAuth }}>
      {children}
    </Contextprovider.Provider>
  );
}
export default UserContextProvider;
