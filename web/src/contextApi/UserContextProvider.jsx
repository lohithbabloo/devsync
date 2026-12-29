import { useCallback, useEffect, useState } from "react";
import { Contextprovider } from "./ContextProvider";
import baseUrl, { bootstrapSession } from "../app/ApiClient";
import { isCredentialFailure } from "../app/authRecovery";
import { clearLoginAttempt } from "../app/authNavigation";
function UserContextProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authState, setAuthState] = useState("loading");
  const reloadAuth = useCallback(async (signal) => {
    setLoading(true);
    setAuthState("loading");
    try {
      await bootstrapSession();
      const response = await baseUrl.get("/api/v1/user/me", {
        signal, redirectOnAuthFailure: window.location.pathname !== "/",
      });
      if (signal?.aborted) return;
      if (!response.data) throw new Error("User profile unavailable");
      setUser(response.data);
      setAuthState("authenticated");
      clearLoginAttempt();
    } catch (e) {
      if (signal?.aborted) return;
      setUser(null);
      setAuthState(isCredentialFailure(e) ? "unauthenticated" : "unavailable");
    } finally {
      if (!signal?.aborted) setLoading(false);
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
      controller.abort();
      setUser(null);
      setAuthState("signed-out");
      setLoading(false);
    };
    window.addEventListener("devsync:signed-out", signedOut);
    window.addEventListener("devsync:authentication-required", sessionEnded);
    return () => {
      controller.abort();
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
