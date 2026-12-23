import useRequest from "../../hooks/useRequest";
import { Entry } from "../../common/Workspace";
import { useContext, useState } from "react";
import { toast } from "sonner";
import baseUrl from "../../app/ApiClient";
import { Contextprovider } from "../../contextApi/ContextProvider";
import Button from "../../common/Button";

function Onboarding() {
  const { user, setUser } = useContext(Contextprovider);
  const [userName, setUserName] = useState("");
  const [email, setEmail] = useState("");
  const { busy: isSaving, run } = useRequest();

  function saveDetails(event) {
    event.preventDefault();
    if (!userName.trim() || !email.trim()) return;
    run(async signal => {
      try {
        const response = await baseUrl.post("/api/v1/user", {
          githubUserName: user?.githubUserName,
          userName: userName.trim(),
          email: email.trim(),
        }, { signal });
        if (signal.aborted) return;
        // The save endpoint echoes the submitted fields without the persisted onboarding flag.
        setUser({ ...user, userName: userName.trim(), email: email.trim(), ...response.data, userOnboarded: true });
        toast.success("Profile saved");
      } catch {
        if (!signal.aborted) toast.error("Failed to save your details. Please try again.");
      }
    });
  }

  return (
    <Entry>
      <h1 className="profile">Set up your profile</h1>
      <form onSubmit={saveDetails}>
        <label>Username
          <input disabled={isSaving} autoComplete="username" value={userName} onChange={e => setUserName(e.target.value)} required />
        </label>
        <label>Email address
          <input disabled={isSaving} type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required />
        </label>
        <Button type="submit" variant="primary" isLoading={isSaving} disabled={!userName.trim() || !email.trim()}>
          {isSaving ? "Saving…" : "Save profile"}
        </Button>
      </form>
    </Entry>
  );
}

export default Onboarding;
