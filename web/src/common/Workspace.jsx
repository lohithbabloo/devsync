import { disconnectGithub, logout } from "../app/ApiClient";
import { BFF } from "../app/authNavigation";
import { useContext, useEffect, useRef, useState } from "react";
import { Link, useLocation, useMatch } from "react-router-dom";
import { Contextprovider } from "../contextApi/ContextProvider";

const paths = {
  down: "m6 9 6 6 6-6",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  sync: "M20 10a8 8 0 0 0-14-3L4 10m0-6v6h6m-6 4a8 8 0 0 0 14 3l2-3m0 6v-6h-6",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  repo: "M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0 0 4h12m-1-4v4M9 7h6",
  expand: "m8 5 7 7-7 7",
};

export function Icon({ name }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <path d={paths[name]} />
  </svg>;
}

function Avatar() {
  return (
    <span className="avatar">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 7 0 0 1 16 0" />
      </svg>
    </span>
  );
}

function Account({ user }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  async function signOut(allDevices, disconnect = false) {
    if (disconnect && !window.confirm(
      "Disconnect GitHub? This revokes the app's GitHub authorization and signs you out on all devices. You can authorize again when you sign in."
    )) return;
    setPending(true);
    setFailure("");
    try {
      if (disconnect) await disconnectGithub();
      else await logout(allDevices);
    } catch {
      setFailure(disconnect
        ? "Disconnect couldn't be confirmed. Check your GitHub authorizations before retrying."
        : "Sign-out couldn't be confirmed. Please retry.");
      setPending(false);
    }
  }
  const account = useRef(null);
  const trigger = useRef(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event) {
      if (!account.current?.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="account" ref={account}>
      <button type="button" ref={trigger} aria-label="Account details"
        aria-expanded={open} aria-controls={open ? "profile-panel" : undefined}
        onClick={() => setOpen(value => !value)}>
        <Avatar />
        <Icon name="down" />
      </button>
      {open && (
        <section id="profile-panel" className="profile-panel" aria-label="DevSync profile">
          <div className="identity">
            <Avatar />
            <div>
              {(user.displayName || user.userName) && <strong>{user.displayName || user.userName}</strong>}
              <p>DevSync profile</p>
            </div>
          </div>
          <dl>
            {user.githubUserName && <><dt>GitHub username</dt><dd>{user.githubUserName}</dd></>}
            {user.email && <><dt>Email address</dt><dd>{user.email}</dd></>}
          </dl>
          <div className="session-actions">
            <button type="button" disabled={pending} onClick={() => signOut(false)}>Sign out</button>
            <button type="button" disabled={pending} onClick={() => signOut(true)}>{BFF ? "Sign out of Authify…" : "Sign out of all devices"}</button>
            {!BFF && <button type="button" disabled={pending} onClick={() => signOut(true, true)}>Disconnect GitHub</button>}
            {failure && <p role="alert">{failure}</p>}
          </div>
        </section>
      )}
    </div>
  );
}

export default function Workspace({ children }) {
  const { user } = useContext(Contextprovider);
  const location = useLocation();
  const route = useMatch("/:repoName/commits/:sha?");
  const { repoName, sha } = route?.params || {};

  return <>
    <header className="mast">
      <div className="wrap">
        <Link to="/" className="brand"><img src="/mark.svg" alt="" width="32" height="32" />DevSync</Link>
        {!BFF && user && (user.userOnboarded || route) && (
          <nav aria-label="Breadcrumb" className={route ? "crumbs" : "crumbs home"}>
            <Link to="/" aria-current={!route ? "page" : undefined}>Repositories</Link>
            {repoName && <>
              <span aria-hidden="true">/</span>
              <Link className="truncate" to={`/${repoName}/commits`} aria-current={!sha ? "page" : undefined}>
                {repoName}
              </Link>
            </>}
            {sha && <><span aria-hidden="true">/</span><span aria-current="page">{sha.slice(0, 7)}</span></>}
          </nav>
        )}
        {user && <Account key={location.key} user={user} />}
      </div>
    </header>
    <main className="wrap">{children}</main>
  </>;
}

export function Entry({ children }) {
  return (
    <section className="entry">
      <div>{children}</div>
      <svg className="graph" aria-hidden="true" viewBox="0 0 480 480" fill="none">
        <defs>
          <pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse">
            <path d="M60 0H0V60" stroke="white" strokeOpacity=".28" />
          </pattern>
        </defs>
        <rect width="480" height="480" fill="url(#grid)" />
        <g stroke="white" strokeWidth="6">
          <path d="M120 480V0M120 420C120 330 240 390 240 300V180C240 90 120 150 120 60M240 300C240 210 360 270 360 180V0" />
          {[[120,420],[120,240],[120,60],[240,300],[240,180],[360,180],[360,60]].map(([x,y],i) =>
            <circle key={i} cx={x} cy={y} r="17" fill={i % 2 ? "white" : "currentColor"} />
          )}
        </g>
      </svg>
    </section>
  );
}
