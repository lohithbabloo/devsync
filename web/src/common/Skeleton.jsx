function Skeleton({ className = "" }) {
  return (
    <div
      className={`animate-pulse skeleton ${className}`.trim()}
      aria-hidden="true"
    />
  );
}

function SkeletonList({ rows = 4, rowClassName = "h-16" }) {
  return (
    <ul className="space-y-3" aria-label="Loading" aria-busy="true">
      {Array.from({ length: rows }).map((_, index) => (
        // eslint-disable-next-line react/no-array-index-key
        <li key={index}>
          <Skeleton className={`w-full ${rowClassName}`} />
        </li>
      ))}
    </ul>
  );
}

export { SkeletonList };
export default Skeleton;
