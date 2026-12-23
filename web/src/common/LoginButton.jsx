import { useCallback, useEffect, useState } from "react";
import { beginLogin } from "../app/authNavigation";
import Button from "./Button";

export function useLoginRedirect(returnTo, autoStart = false) {
  const [redirecting, setRedirecting] = useState(() => Boolean(window.__devsyncLoginStarted));

  useEffect(() => {
    if (autoStart && beginLogin({ returnTo })) setRedirecting(true);
  }, [autoStart, returnTo]);

  useEffect(() => {
    if (!redirecting) return;
    // Navigation may be cancelled by the browser. Allow a deliberate retry.
    const timer = setTimeout(() => setRedirecting(false), 10000);
    return () => clearTimeout(timer);
  }, [redirecting]);

  const login = useCallback(() => {
    if (!redirecting && beginLogin({ force: true, returnTo })) setRedirecting(true);
  }, [redirecting, returnTo]);

  return { login, redirecting };
}

export default function LoginButton({ autoStart = false, returnTo, children }) {
  const { login, redirecting } = useLoginRedirect(returnTo, autoStart);
  return <Button variant="primary" onClick={login} isLoading={redirecting}>
    {redirecting ? "Redirecting…" : <>Continue with GitHub {children}</>}
  </Button>;
}
