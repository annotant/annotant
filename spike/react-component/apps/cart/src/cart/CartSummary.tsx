// A few lines first, so that line numbers mean something.

type Props = { items: string[] }

export function CartSummary({ items }: Props) {
  return (
    <section className="summary">
      <h2>Summary</h2>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  )
}
