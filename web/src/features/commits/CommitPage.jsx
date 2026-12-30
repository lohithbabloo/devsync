import { Icon } from "../../common/Workspace";
import Button from "../../common/Button";
import Summary from "./Summary";
import { useCallback, useState } from "react";
import { Link, useParams } from "react-router-dom";
import baseUrl from "../../app/ApiClient";
import { formatDate } from "../../utils/formatters";
import EmptyState from "../../common/EmptyState";
import ErrorState from "../../common/ErrorState";
import { SkeletonList } from "../../common/Skeleton";
import { useResource } from "../../hooks/useRequest";
import useSummary, { SUMMARY_LIMIT } from "./useSummary";

function CommitPage() {
  const { repoName } = useParams();
  const load = useCallback(async signal => {
    const { data } = await baseUrl.get(`/api/v1/github/${repoName}/commits`, { signal });
    if (!Array.isArray(data) || data.some(item => !item?.sha || typeof item.commit?.message !== "string")) {
      throw new Error("Invalid commit list");
    }
    return data;
  }, [repoName]);
  const { status, data: commits = [], reload } = useResource(load);
  const [selectedCommits, setSelectedCommits] = useState(new Set());
  const { busy, result, generate, clearResult } = useSummary();

  const toggleCommit = (sha) => {
    clearResult();
    setSelectedCommits((previous) => {
      const updated = new Set(previous);

      if (updated.has(sha)) {
        updated.delete(sha);
      } else {
        updated.add(sha);
      }

      return updated;
    });
  };

  const handleGenerateSummary = () => {
    if (!selectedCommits.size || selectedCommits.size > SUMMARY_LIMIT) return;
    const shas = commits.filter(item => selectedCommits.has(item.sha)).map(item => item.sha);
    generate(async signal => {
      const { data } = await baseUrl.post(`/api/v1/github/${repoName}/commits`, shas, { signal });
      if (!Array.isArray(data) || data.length !== shas.length ||
          !shas.every(sha => data.some(item => item.sha === sha))) {
        throw new Error("Incomplete commit details");
      }
      return data;
    });
  };

  const selectAll = () => {
    clearResult();
    setSelectedCommits(new Set(commits.slice(0, SUMMARY_LIMIT).map(item => item.sha)));
  };

  const clearSelection = () => {
    clearResult();
    setSelectedCommits(new Set());
  };

  const count = selectedCommits.size;
  return <>
    <div className="heading history">
      <h1>Commits {status === "ready" && <sup>{commits.length}</sup>}</h1>
      {status === "ready" && commits.length > 0 && (
        <div className="tools">
          <span aria-live="polite">{count ? count + " selected" : "Select commits"} · Up to {SUMMARY_LIMIT} per summary</span>
          {count > 0 && <button disabled={busy} onClick={clearSelection}>Clear</button>}
          {count === 0 && <button disabled={busy} onClick={selectAll}>
            {commits.length > SUMMARY_LIMIT ? "Select first " + SUMMARY_LIMIT : "Select all"}
          </button>}
          <Button cooldownMs={1500} variant="primary" disabled={!count || count > SUMMARY_LIMIT} isLoading={busy} onClick={handleGenerateSummary}>
            {busy ? "Generating…" : "Generate summary"}
          </Button>
        </div>
      )}
    </div>
    {status === "loading" && <SkeletonList rows={6} />}
    {status === "error" && <ErrorState title="Couldn't load commits" onRetry={reload} />}
    {status === "ready" && !commits.length &&
      <EmptyState title="No commits found" description="This repository doesn't have any commits yet." />}
    {status === "ready" && commits.length > 0 && <>
      <Summary result={result} />
      <ul className="panel">
        {commits.map(({ sha, commit }) => (
          <li key={sha} className="row change">
            <input type="checkbox" checked={selectedCommits.has(sha)} disabled={busy || (count >= SUMMARY_LIMIT && !selectedCommits.has(sha))}
              onChange={() => toggleCommit(sha)} aria-label={`Select commit ${commit?.message}`} />
            <Link to={`/${repoName}/commits/${sha}`}>
              <div className="min-w-0">
                <strong className="truncate block">{commit?.message}</strong>
                {commit?.committer?.name && <span>{commit.committer.name}</span>}
              </div>
              <time dateTime={commit?.committer?.date}>{formatDate(commit?.committer?.date)}</time>
              <span className="sha">{sha.slice(0, 7)}</span>
              <Icon name="arrow" />
            </Link>
          </li>
        ))}
      </ul>
    </>}
  </>;
}

export default CommitPage;
