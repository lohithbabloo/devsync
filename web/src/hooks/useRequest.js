import { useCallback, useEffect, useRef, useState } from "react";

// Lock immediately, including calls made before React renders the disabled button.
export default function useRequest() {
  const active = useRef(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  const run = useCallback(async task => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      return await task(controller.signal);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }, []);

  return { busy, run };
}

// Pass a stable loader. Each route owns its request and discards cancelled results.
export function useResource(load) {
  const { run } = useRequest();
  const [state, setState] = useState({ status: "loading" });
  const reload = useCallback(() => run(async signal => {
    setState({ status: "loading" });
    try {
      const data = await load(signal);
      if (signal.aborted) return;
      setState({ status: "ready", data });
      return true;
    } catch {
      if (signal.aborted) return;
      setState({ status: "error" });
      return false;
    }
  }), [load, run]);

  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
