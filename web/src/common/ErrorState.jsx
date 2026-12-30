import Button from "./Button";
import EmptyState from "./EmptyState";

export default function ErrorState({
  title = "Something went wrong",
  description = "We couldn't load this data. Please try again.",
  onRetry,
}) {
  return <div role="alert">
    <EmptyState title={title} description={description}>
      {onRetry && <Button onClick={onRetry}>Retry</Button>}
    </EmptyState>
  </div>;
}
