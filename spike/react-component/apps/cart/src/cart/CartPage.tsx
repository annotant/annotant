import { Component, Suspense, lazy, memo, forwardRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Slot } from '@radix-ui/react-slot'
import * as Switch from '@radix-ui/react-switch'
import { CartSummary } from './CartSummary'
import { Card } from '../lib/Card'

const LazyPanel = lazy(() => import('./LazyPanel'))

const Badge = memo(function Badge({ count }: { count: number }) {
  return <span className="badge">{count} items</span>
})

const Field = forwardRef<HTMLInputElement, { label: string }>(function Field(
  { label },
  ref,
) {
  return (
    <label className="field">
      {label}
      <input ref={ref} />
    </label>
  )
})

const Anonymous = memo((props: { text: string }) => <em>{props.text}</em>)

class ClassBox extends Component<{ children: React.ReactNode }> {
  render() {
    return <aside className="class-box">{this.props.children}</aside>
  }
}

function Outer() {
  return <Middle />
}
function Middle() {
  return <Inner />
}
function Inner() {
  return <div className="nested">Nested three deep</div>
}

function Modal() {
  return createPortal(<div className="modal">In a portal</div>, document.body)
}

export function CartPage() {
  const [rows] = useState(['Apples', 'Pears', 'Plums'])
  return (
    <main>
      <h1>Your cart</h1>
      <Badge count={3} />
      <CartSummary items={rows} />
      <Card title="Promo">
        <p className="promo">Use code SPRING</p>
      </Card>
      <Field label="Coupon" />
      <Anonymous text="anonymous memo" />
      <ClassBox>
        <b>In a class</b>
      </ClassBox>
      <Outer />
      <Slot className="slotted">
        <button>Checkout</button>
      </Slot>
      <Suspense fallback={<p>Loading…</p>}>
        <LazyPanel />
      </Suspense>
      <Modal />
      <Switch.Root className="switch">
        <Switch.Thumb className="thumb" />
      </Switch.Root>
      <Price value={4} />
      <AfterNothing />
    </main>
  )
}

// memo(forwardRef(…)): two fibers, MemoComponent over ForwardRef, for one component.
const Price = memo(
  forwardRef<HTMLSpanElement, { value: number }>(function Price({ value }, ref) {
    return (
      <span ref={ref} className="price">
        ${value}
      </span>
    )
  }),
)

function Nothing() {
  return null
}

// Its first child renders nothing: the <p> is still its root.
function AfterNothing() {
  return (
    <>
      <Nothing />
      <p className="after-nothing">After a component that renders nothing</p>
    </>
  )
}
