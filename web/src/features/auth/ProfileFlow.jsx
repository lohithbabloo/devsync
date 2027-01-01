import { useContext, useState } from "react";
import { Contextprovider } from "../../contextApi/ContextProvider";
import api from "../../app/ApiClient";
import Button from "../../common/Button";
import LoginButton from "../../common/LoginButton";
import Loader from "../../common/Loader";
import { Entry } from "../../common/Workspace";
import useRequest from "../../hooks/useRequest";

function Setup({ user, setUser }) {
  const [name, setName] = useState(user.displayName || "");
  const [failed, setFailed] = useState(false);
  const { busy, run } = useRequest();
  function save(event) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setFailed(false);
    run(async signal => {
      try {
        const { data } = await api.post("/api/v1/user", { displayName: name.trim() }, { signal });
        if (data.id !== user.id || data.onboardingComplete !== true || !data.displayName) throw new Error();
        if (!signal.aborted) setUser(data);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    });
  }
  return <Entry>
    <h1>Set up your profile</h1>
    <form onSubmit={save}>
      <label>Display name
        <input required maxLength={80} disabled={busy} autoComplete="nickname" value={name}
          onChange={event => setName(event.target.value)} />
      </label>
      {failed && <p role="alert">We couldn’t confirm your changes. Reload to check before trying again.</p>}
      <Button type="submit" variant="primary" disabled={busy || !name.trim()}>Save profile</Button>
    </form>
  </Entry>;
}

export default function ProfileFlow() {
  const { user, setUser, loading, authState, reloadAuth } = useContext(Contextprovider);
  if (loading) return <Loader />;
  if (authState === "unavailable") return <Entry>
    <h1>We couldn’t check your session</h1>
    <p role="alert">Your session may still be active. Try again when the service is available.</p>
    <Button onClick={() => reloadAuth()}>Retry</Button>
  </Entry>;
  if (!user) return <Entry>
    <h1>Sign in to DevSync</h1>
    {new URLSearchParams(window.location.search).has("loginFailed") &&
      <p role="alert">Sign-in didn’t finish. Try again when you’re ready.</p>}
    <p>Authify verifies your GitHub identity. Repository access is a separate step.</p>
    <LoginButton />
  </Entry>;
  if (!user.onboardingComplete) return <Setup key={user.id} user={user} setUser={setUser} />;
  return <Entry>
    <h1>Welcome, {user.displayName}</h1>
    <p>You’re signed in. Repository access isn’t available in this sign-in pilot yet.</p>
  </Entry>;
}
