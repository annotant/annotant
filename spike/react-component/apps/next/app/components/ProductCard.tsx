// A Server Component: no client fiber of its own.

export async function ProductCard({ name }: { name: string }) {
  return (
    <article className="product">
      <h2>{name}</h2>
      <p className="price">$42</p>
    </article>
  )
}
