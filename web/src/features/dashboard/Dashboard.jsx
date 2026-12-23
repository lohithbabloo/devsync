import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import baseUrl from "../../app/ApiClient";
import Button from "../../common/Button";
import EmptyState from "../../common/EmptyState";
import ErrorState from "../../common/ErrorState";
import { Icon } from "../../common/Workspace";
import { SkeletonList } from "../../common/Skeleton";
import { useResource } from "../../hooks/useRequest";

async function fetchRepos(signal) {
  const { data } = await baseUrl.get("/api/v1/github/repos", { signal });
  if (!Array.isArray(data) || data.some(repo => typeof repo?.name !== "string" ||
      (repo.description != null && typeof repo.description !== "string"))) {
    throw new Error("Invalid repository list");
  }
  return data;
}

export default function Dashboard() {
  const { status, data: repos = [], reload } = useResource(fetchRepos);
  const [query, setQuery] = useState("");

  const handleSync = async () => {
    const success = await reload();
    if (success === true) toast.success("Repositories synced");
    if (success === false) toast.error("Failed to sync repositories");
  };

  const search = query.trim().toLowerCase();
  const visible = repos.filter(repo =>
    [repo.name, repo.description].some(value => value?.toLowerCase().includes(search))
  );

  return <>
    <div className="heading dashboard">
      <h1>Repositories {status === "ready" && <sup>{repos.length}</sup>}</h1>
      {status === "ready" && repos.length > 0 && (
        <label className="search">
          <Icon name="search" />
          <input type="search" aria-label="Search repositories" placeholder="Search repositories"
            value={query} onChange={e => setQuery(e.target.value)} />
        </label>
      )}
      <Button variant="primary" aria-label="Sync repositories" cooldownMs={1500} onClick={handleSync} isLoading={status === "loading"}>
        {status === "loading" ? "Syncing…" : <><Icon name="sync" /> Sync</>}
      </Button>
    </div>
    {status === "loading" && <SkeletonList rows={6} />}
    {status === "error" && <ErrorState title="Couldn't load repositories" onRetry={reload} />}
    {status === "ready" && (repos.length === 0 ?
      <EmptyState title="No repositories yet" description="Connect a GitHub repository, then sync to see it here." /> :
      <>
        {!visible.length && <EmptyState title="No matching repositories" description="Try another name or description.">
          <Button onClick={() => setQuery("")}>Clear search</Button>
        </EmptyState>}
        {visible.length > 0 && <div className="panel">
          <div className="repo labels" aria-hidden="true">
            <span>Repository</span>
            <span>Description</span>
          </div>
          <ul>
            {visible.map(repo => (
              <li key={repo.id}>
                <Link className="row repo" to={`/${repo.name}/commits`}>
                  <Icon name="repo" />
                  <strong>{repo.name}</strong>
                  <span className="description">{repo.description}</span>
                  <span className="view"><span>View commits</span><Icon name="arrow" /></span>
                </Link>
              </li>
            ))}
          </ul>
        </div>}
      </>
    )}
  </>;
}
