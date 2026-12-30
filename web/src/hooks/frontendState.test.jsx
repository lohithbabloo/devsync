import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import Button from "../common/Button";
import { useResource } from "./useRequest";
import useSummary from "../features/commits/useSummary";
import ai from "../app/AiClientBaseUrl";

jest.mock("../app/AiClientBaseUrl", () => ({ post: jest.fn() }));

test("rapid clicks are blocked even when the first action completes immediately", () => {
  jest.useFakeTimers();
  try {
    const click = jest.fn();
    render(<Button cooldownMs={1500} onClick={click}>Sync</Button>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(click).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(1500));
    fireEvent.click(button);
    expect(click).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

test("overlapping loads are ignored and navigation cancels the active request", async () => {
  let finish;
  const load = jest.fn(() => new Promise(resolve => { finish = resolve; }));
  const { result, unmount } = renderHook(() => useResource(load));
  await act(async () => { await result.current.reload(); });
  expect(load).toHaveBeenCalledTimes(1);
  expect(result.current.status).toBe("loading");
  unmount();
  expect(load.mock.calls[0][0].aborted).toBe(true);
  finish([]);
});

test("a failed load allows an explicit retry", async () => {
  const load = jest.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]);
  const { result } = renderHook(() => useResource(load));
  await act(async () => {});
  expect(result.current.status).toBe("error");
  await act(async () => { await result.current.reload(); });
  expect(result.current.status).toBe("ready");
});

test("single and multiple commits share one guarded summary request and recover after errors", async () => {
  const item = { commit: { message: "Fix test" }, files: [{ filename: "a", patch: "+a" }] };
  const load = jest.fn(() => [item]);
  ai.post.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ data: { commitSummary: "Done" } });
  const { result } = renderHook(useSummary);
  await act(async () => {
    await Promise.all([result.current.generate(load), result.current.generate(load)]);
  });
  expect(load).toHaveBeenCalledTimes(1);
  expect(ai.post).toHaveBeenCalledWith("/commit-summary", expect.objectContaining({
    userRequestDto: [{ userPrompt: "Fix test", fileChanges: [{ fileName: "a", fileDiff: "+a" }] }],
  }), expect.objectContaining({ signal: expect.anything() }));
  expect(result.current.result.error).toBeTruthy();
  expect(result.current.busy).toBe(false);
  await act(async () => { await result.current.generate(() => [item, item]); });
  expect(ai.post.mock.calls[1][1].userRequestDto).toHaveLength(2);
  expect(result.current.result.text).toBe("Done");
});
