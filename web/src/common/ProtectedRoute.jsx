import { useContext, useEffect } from "react";
import { useLocation } from "react-router-dom";
import Loader from "./Loader";
import { Contextprovider } from "../contextApi/ContextProvider";
import { beginLogin } from "../app/authNavigation";
import ErrorState from "./ErrorState";
import Button from "./Button";

function ProtectedRoute({ children }) {
  const { user, loading, authState, reloadAuth } = useContext(Contextprovider);
  const location = useLocation();
  const returnTo = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
  useEffect(() => {
    if (!loading && !user && authState === "unauthenticated") beginLogin({ returnTo });
  }, [loading, user, authState, returnTo]);

  if (loading) {
    return <Loader />;
  }

  if (!user) {
    if (authState === "unavailable") return <ErrorState title="Authentication service unavailable"
      description="Your page has been preserved. Try again when the service is available."
      onRetry={() => reloadAuth()} />;
    return <div className="min-h-screen bg-slate-950 p-8 text-white">
      <p className="mb-4">Sign in to continue to this page.</p>
      <Button onClick={() => beginLogin({ force: true, returnTo })}>Continue with GitHub</Button>
    </div>;
  }

  return children;
}

export default ProtectedRoute;
