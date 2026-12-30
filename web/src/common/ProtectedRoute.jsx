import { Fragment, useContext } from "react";
import { useLocation } from "react-router-dom";
import Loader from "./Loader";
import { Contextprovider } from "../contextApi/ContextProvider";
import ErrorState from "./ErrorState";
import LoginButton from "./LoginButton";

function ProtectedRoute({ children }) {
  const { user, loading, authState, reloadAuth } = useContext(Contextprovider);
  const location = useLocation();
  const returnTo = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;


  if (loading) {
    return <Loader />;
  }

  if (!user) {
    if (authState === "unavailable") return <ErrorState title="Authentication service unavailable"
      description="Your page has been preserved. Try again when the service is available."
      onRetry={() => reloadAuth()} />;
    return <div className="notice">
      <p className="mb-4">Sign in to continue to this page.</p>
      <LoginButton autoStart={authState === "unauthenticated"} returnTo={returnTo} />
    </div>;
  }

  // Reset request and selection state when navigating between repositories or SHAs.
  return <Fragment key={location.pathname}>{children}</Fragment>;
}

export default ProtectedRoute;
