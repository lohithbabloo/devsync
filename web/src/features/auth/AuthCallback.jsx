import { useContext } from "react";
import { useLocation } from "react-router-dom";
import LandingPage from "./LandingPage";
import Onboarding from "./Onboarding";
import Dashboard from "../dashboard/Dashboard";
import { Contextprovider } from "../../contextApi/ContextProvider";

function AuthCallback() {
  const { user } = useContext(Contextprovider);
  const location = useLocation();

  // The public page stays usable during session discovery and service outages.
  if (!user) return <LandingPage key={location.key} />;
  return user.userOnboarded ? <Dashboard /> : <Onboarding />;
}

export default AuthCallback;
