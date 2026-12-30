import { useState } from "react";
import aiBaseUrl from "../../app/AiClientBaseUrl";
import { endpoints } from "../../app/Endpoints";
import useRequest from "../../hooks/useRequest";

export const SUMMARY_LIMIT = 5;

export default function useSummary() {
  const { run, busy } = useRequest();
  const [result, setResult] = useState(null);
  const clearResult = () => setResult(null);

  function generate(loadDetails) {
    return run(async signal => {
      clearResult();
      try {
        const details = await loadDetails(signal);
        if (signal.aborted) return;
        if (!details.length || details.length > SUMMARY_LIMIT) throw new Error("Invalid selection");
        const userRequestDto = details.map(({ commit, files }) => ({
          userPrompt: commit.message,
          fileChanges: (files ?? []).map(file => ({
            fileName: file.filename,
            fileDiff: file.patch,
          })),
        }));
        const response = await aiBaseUrl.post(endpoints.ai_url.summary, {
          model: "claude-sonnet-4-5",
          userRequestDto,
        }, { signal });
        if (signal.aborted) return;
        const text = response.data?.commitSummary;
        setResult(typeof text === "string" && text.trim()
          ? { text }
          : { error: "The AI service returned no summary." });
      } catch {
        if (!signal.aborted) setResult({ error: "Couldn't generate a summary. Try again later." });
      }
    });
  }

  return { busy, result, generate, clearResult };
}
