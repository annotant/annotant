import { ProductCard } from './components/ProductCard'
import { Counter } from './components/Counter'
import { Panel } from './components/Panel'

export default async function Page() {
  return (
    <main className="page">
      <h1>Shop</h1>
      <ProductCard name="Kettle" />
      <Counter />
      <Panel>
        <p className="from-server">Server text in a client panel</p>
      </Panel>
    </main>
  )
}
