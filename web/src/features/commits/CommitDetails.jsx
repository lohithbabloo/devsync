import { Icon } from "../../common/Workspace";
import Button from "../../common/Button";
import Summary from "./Summary";
import { useCallback } from "react";
import { useParams } from "react-router-dom";
import baseUrl from "../../app/ApiClient";
import { formatDate, formatRelativeTime } from "../../utils/formatters";
import ErrorState from "../../common/ErrorState";
import Skeleton from "../../common/Skeleton";
import { useResource } from "../../hooks/useRequest";
import useSummary from "./useSummary";

function CommitDetails() {
  const { repoName, sha } = useParams();
  const load = useCallback(async signal => {
    const { data } = await baseUrl.post(`/api/v1/github/${repoName}/commits`, [sha], { signal });
    if (!Array.isArray(data)) throw new Error("Invalid commit response");
    const detail = data.find(item => item?.sha?.toLowerCase().startsWith(sha.toLowerCase()));
    if (!detail) return null;
    if (typeof detail.commit?.message !== "string" || (detail.files != null &&
        (!Array.isArray(detail.files) || detail.files.some(file => typeof file?.filename !== "string" ||
          (file.patch != null && typeof file.patch !== "string"))))) {
      throw new Error("Invalid commit details");
    }
    return detail;
  }, [repoName, sha]);
  const { status, data: commitDetails, reload } = useResource(load);
  const { busy, result, generate } = useSummary();

  const { commit, stats, files } = commitDetails || {};
  const [title, ...body] = (commit?.message || "").split("\n");
  const date = commit?.committer?.date;
  return <>
    {status === "loading" && <div role="status" aria-label="Loading commit"><Skeleton className="h-24" /></div>}
    {status === "error" && <ErrorState title="Couldn't load this commit" onRetry={reload} />}
    {status === "ready" && !commitDetails &&
      <ErrorState title="Commit not found" description="This commit may have been removed or the SHA is incorrect." />}
    {status === "ready" && commitDetails && <>
      <div className="heading detail">
        <div>
          <p>{repoName} / {commitDetails.sha || sha}</p>
          <h1>{title}</h1>
          {body.length > 0 && <p className="whitespace-pre-wrap">{body.join("\n").trim()}</p>}
        </div>
        <Button variant="primary" cooldownMs={1500} onClick={() => generate(() => [commitDetails])} isLoading={busy}>
          {busy ? "Generating…" : "Generate summary"}
        </Button>
      </div>
      <div className="metadata">
        <strong>{commit?.committer?.name || "Unknown committer"}</strong>
        {date && <span>{formatDate(date)} ({formatRelativeTime(date)})</span>}
      </div>
      <Summary result={result} />
      <section className="panel review">
        <div className="files">
          <h2>Files changed {files && <sup>{files.length}</sup>}</h2>
          {stats && <Totals data={stats} />}
        </div>
        {files?.map(file => (
          <details key={file.filename}>
            <summary>
              <Icon name="expand" />
              <span>{file.filename.split("/").map((part, index) => (
                <span key={index}>{index > 0 && <>/<wbr /></>}{part}</span>
              ))}</span>
              <Totals data={file} />
            </summary>
            <pre tabIndex={0}>{file.patch ? file.patch.split("\n").map((line, index) => (
              <span key={index} className={line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : ""}>
                {index > 0 && "\n"}{line}
              </span>
            )) : "No preview available for this file."}</pre>
          </details>
        ))}
      </section>
    </>}
  </>;
}

function Totals({ data }) {
  return <span className="totals">+{data.additions ?? 0} <span>−{data.deletions ?? 0}</span></span>;
}

export default CommitDetails;
