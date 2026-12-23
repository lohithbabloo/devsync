import { useContext, useEffect, useState } from "react";
import { Contextprovider } from "../../contextApi/ContextProvider";
import Button from "../../common/Button";
import { useLoginRedirect } from "../../common/LoginButton";
import { Entry, Icon } from "../../common/Workspace";

export default function LandingPage() {
  const { loading, authState, reloadAuth } = useContext(Contextprovider);
  const [requested, setRequested] = useState(false);
  const { redirecting, login } = useLoginRedirect();

  function requestLogin() {
    setRequested(true);
    // Join the initial check if it's still running. Otherwise check Authify
    // again before leaving DevSync, since availability may have changed.
    if (!loading) reloadAuth();
  }

  useEffect(() => {
    if (requested && !loading && authState === "unauthenticated") {
      setRequested(false);
      login();
    }
  }, [requested, loading, authState, login]);

  if (requested && !loading && authState === "unavailable") {
    return (
      <section className="notice">
        <div role="alert">
          <h2>Authentication service unavailable</h2>
          <p>DevSync couldn’t reach Authify to start GitHub sign-in. Please try again.</p>
        </div>
        <div className="flex flex-wrap gap-x-4">
          <Button variant="primary" onClick={requestLogin}>Retry</Button>
          <Button onClick={() => setRequested(false)}>Back to home</Button>
        </div>
      </section>
    );
  }

  return <Entry>
    <h1>Follow every<br /><span>commit.</span></h1>
    <p>Browse your GitHub repositories, trace a change to its commit, and review the diff file by file.</p>
    <Button variant="primary" onClick={requestLogin} isLoading={requested || redirecting}>
      {redirecting ? "Redirecting…" : requested ? "Checking sign-in…" : <>Continue with GitHub <Icon name="arrow" /></>}
    </Button>
  </Entry>;
}
