import { Spinner } from "./Button";

export default function Loader() {
  return <p role="status" className="loading"><Spinner /> Checking your session…</p>;
}
