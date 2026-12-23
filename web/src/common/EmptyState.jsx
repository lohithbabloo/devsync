export default function EmptyState({ title, description, children }) {
  return <section className="notice">
    <h2>{title}</h2>
    <p>{description}</p>
    {children}
  </section>;
}
