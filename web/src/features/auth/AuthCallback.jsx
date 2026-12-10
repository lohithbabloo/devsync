import { useContext } from "react";
import Loader from "../../common/Loader";
import LandingPage from "./LandingPage";
import Onboarding from "./Onboarding";
import Dashboard from "../dashboard/Dashboard";
import { Contextprovider } from "../../contextApi/ContextProvider";
import ErrorState from "../../common/ErrorState";

function AuthCallback() {
  const { user, loading, authState, reloadAuth } = useContext(Contextprovider);

  if (loading) {
    return <Loader />;
  }

  if (!user) {
    if (authState === "unavailable") return <ErrorState title="Authentication service unavailable"
      onRetry={() => reloadAuth()} />;
    return <LandingPage />;
  }

  if (user && !user.userOnboarded) {
    return <Onboarding />;
  }

  return <Dashboard />;
}

export default AuthCallback;
