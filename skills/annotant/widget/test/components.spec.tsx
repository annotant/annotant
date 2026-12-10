import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import { ElementPicker, HOVER_DWELL_MS } from '../src/overlays'
import { componentOf, pathOf } from '../src/react'

// React DOM's fibers, as a dev build leaves them on the page: built by hand,
// so each case says what React would. Positions are a Vite dev server's.
const APP = 'http://localhost:5173'
const LIB = `${APP}/node_modules/.vite/deps`

interface FakeFiber {
  tag: number
  type: unknown
  elementType: unknown
  return: FakeFiber | null
  child: FakeFiber | null
  sibling: FakeFiber | null
  alternate: FakeFiber | null
  stateNode: unknown
  _debugOwner?: unknown
  _debugStack?: { stack: string }
  _debugSource?: { fileName: string; lineNumber: number; columnNumber: number }
}

/** A function component named `name` (its displayName when it holds a dot). */
const renderNothing = () => null

function named(name: string) {
  // A new function each time, as each component is.
  const type = renderNothing.bind(null)
  Object.defineProperty(type, 'name', { value: name })
  if (name.includes('.')) Object.assign(type, { displayName: name })
  return type
}

/** React 19's stack: the jsx() frame, then the render function that wrote the JSX, at `where`. */
const stack = (fn: string, where: string) => ({
  stack: `Error: react-stack-top-frame\n    at jsxDEV (${LIB}/react_jsx-dev-runtime.js:250:30)\n    at ${fn} (${where})`,
})

/** Each element's fiber, as built. */
const fibers = new WeakMap<Element, FakeFiber>()

interface Spec {
  /** A component's name, or an element (a host fiber). */
  of: string | HTMLElement
  /** The component whose render wrote it, by name. */
  owner?: string
  /** Where its JSX is: `fn@url:line:col`. */
  at?: string
  children?: Spec[]
}

/**
 * The fibers of `spec`, as React DOM would leave them: each element holds its
 * fiber, and its children elements in the DOM. Returns the root fiber.
 */
function build(spec: Spec) {
  const byName = new Map<string, FakeFiber>()
  const owned: [FakeFiber, string][] = []
  const walk = (node: Spec, parent: FakeFiber | null, dom: HTMLElement | null) => {
    const host = typeof node.of === 'string' ? undefined : node.of
    const type =
      typeof node.of === 'string' ? named(node.of) : node.of.tagName.toLowerCase()
    const fiber: FakeFiber = {
      tag: host ? 5 : 0,
      type,
      elementType: type,
      return: parent,
      child: null,
      sibling: null,
      alternate: null,
      stateNode: host ?? null,
      _debugOwner: null,
    }
    if (node.at) {
      const split = node.at.indexOf('@')
      Object.assign(fiber, {
        _debugStack: stack(node.at.slice(0, split), node.at.slice(split + 1)),
      })
    }
    if (node.owner) owned.push([fiber, node.owner])
    if (host) {
      Object.assign(host, { __reactFiber$test: fiber })
      fibers.set(host, fiber)
      dom?.append(host)
    } else if (typeof node.of === 'string') byName.set(node.of, fiber)
    let last: FakeFiber | null = null
    for (const child of node.children ?? []) {
      const built = walk(child, fiber, host ?? dom)
      if (last) last.sibling = built
      else fiber.child = built
      last = built
    }
    return fiber
  }
  const root = walk(spec, null, null)
  for (const [fiber, owner] of owned)
    Object.assign(fiber, { _debugOwner: byName.get(owner) })
  return root
}

const el = (tag: string, text = '') => {
  const element = document.createElement(tag)
  if (text) element.textContent = text
  return element
}

/**
 * A cart page: `<main>` holds CartSummary (a `<section>` with an `<h2>`),
 * a Card wrapping a `<p>` the page wrote, Radix's Switch and a button
 * inside Radix's Slot.
 */
function cart() {
  const main = el('main')
  const section = el('section')
  const h2 = el('h2', 'Your cart')
  const card = el('div')
  const p = el('p', 'Free shipping')
  const switchButton = el('button')
  const slotted = el('button', 'Checkout')
  build({
    of: 'App',
    children: [
      {
        of: 'CartPage',
        owner: 'App',
        at: `App@${APP}/src/App.tsx:9:7`,
        children: [
          {
            of: main,
            owner: 'CartPage',
            at: `CartPage@${APP}/src/cart/CartPage.tsx:40:5`,
            children: [
              {
                of: 'CartSummary',
                owner: 'CartPage',
                at: `CartPage@${APP}/src/cart/CartPage.tsx:51:7`,
                children: [
                  {
                    of: section,
                    owner: 'CartSummary',
                    at: `CartSummary@${APP}/src/cart/CartSummary.tsx:7:5`,
                    children: [
                      {
                        of: h2,
                        owner: 'CartSummary',
                        at: `CartSummary@${APP}/src/cart/CartSummary.tsx:8:7`,
                      },
                    ],
                  },
                ],
              },
              {
                of: 'Card',
                owner: 'CartPage',
                at: `CartPage@${APP}/src/cart/CartPage.tsx:60:7`,
                children: [
                  {
                    of: card,
                    owner: 'Card',
                    at: `Card@${APP}/src/lib/Card.tsx:3:10`,
                    children: [
                      {
                        of: p,
                        owner: 'CartPage',
                        at: `CartPage@${APP}/src/cart/CartPage.tsx:61:9`,
                      },
                    ],
                  },
                ],
              },
              {
                of: 'Switch',
                owner: 'CartPage',
                at: `CartPage@${APP}/src/cart/CartPage.tsx:68:7`,
                children: [
                  {
                    of: 'Primitive.button',
                    owner: 'Switch',
                    at: `Switch@${LIB}/@radix-ui_react-switch.js:60:9`,
                    children: [
                      {
                        of: switchButton,
                        owner: 'Primitive.button',
                        at: `Primitive.button@${LIB}/chunk-primitive.js:40:13`,
                      },
                    ],
                  },
                ],
              },
              {
                of: 'Slot.Slot',
                owner: 'CartPage',
                at: `CartPage@${APP}/src/cart/CartPage.tsx:70:7`,
                children: [
                  {
                    of: 'SlotClone',
                    owner: 'Slot.Slot',
                    at: `Slot@${LIB}/@radix-ui_react-slot.js:20:12`,
                    children: [
                      {
                        // cloneElement keeps the stack of where the page wrote it.
                        of: slotted,
                        owner: 'SlotClone',
                        at: `CartPage@${APP}/src/cart/CartPage.tsx:71:9`,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  return { main, section, h2, card, p, switchButton, slotted }
}

const project = () => 'project' as const
const labelOf = (element: Element) =>
  pathOf(element, project)
    .items.map((item) => item.name)
    .join(' › ')

test('an element inside a component: the component, then its tag', () => {
  expect(labelOf(cart().h2)).toBe('CartSummary › h2')
})

test('an element passed as children: the wrapper the reader sees, not the page that wrote it', () => {
  expect(labelOf(cart().p)).toBe('Card › p')
})

test("a component's root: that component, then the first one rendering more", () => {
  expect(labelOf(cart().section)).toBe('CartPage › CartSummary › section')
})

test("a library's components show as one, the one the project uses", () => {
  expect(labelOf(cart().switchButton)).toBe('CartPage › Switch › button')
})

test("an element Radix's Slot clones: Slot, as one library component", () => {
  expect(labelOf(cart().slotted)).toBe('CartPage › Slot › button')
})

test('without React, or on a production build: the tag alone', () => {
  const button = el('button')
  expect(labelOf(button)).toBe('button')
  // A production build's fibers: no names worth showing (a minifier's), no owners.
  const host: FakeFiber = {
    tag: 5,
    type: 'button',
    elementType: 'button',
    return: null,
    child: null,
    sibling: null,
    alternate: null,
    stateNode: button,
  }
  const component: FakeFiber = {
    ...host,
    tag: 0,
    type: named('a'),
    elementType: named('a'),
    stateNode: null,
    child: host,
  }
  host.return = component
  Object.assign(button, { __reactFiber$prod: host })
  expect(labelOf(button)).toBe('button')
})

test("React 18's _debugSource: the same path, and the file as written", () => {
  const { section } = cart()
  // React 18 gives the original file and no stack.
  const fiber = fibers.get(section)
  Reflect.deleteProperty(fiber ?? {}, '_debugStack')
  Object.assign(fiber ?? {}, {
    _debugSource: {
      fileName: '/app/src/cart/CartSummary.tsx',
      lineNumber: 7,
      columnNumber: 5,
    },
  })
  expect(labelOf(section)).toBe('CartPage › CartSummary › section')
  expect(componentOf(section, project)?.frame).toBe('/app/src/cart/CartSummary.tsx:7:5')
})

test('a position the server has not placed yet is asked for, the project meanwhile', () => {
  const { h2 } = cart()
  const { pending } = pathOf(h2, () => undefined)
  expect(pending).toContain(`${APP}/src/cart/CartSummary.tsx:7:5`)
})

test("a component's root carries where it is written and where it is used", () => {
  expect(componentOf(cart().section, project)).toEqual({
    name: 'CartSummary',
    root: true,
    path: ['CartPage', 'CartSummary'],
    frame: `${APP}/src/cart/CartSummary.tsx:7:5`,
    usedIn: 'CartPage',
    usedFrame: `${APP}/src/cart/CartPage.tsx:51:7`,
  })
})

test('an element passed as children is the component that wrote it', () => {
  expect(componentOf(cart().p, project)).toEqual({
    name: 'CartPage',
    path: ['Card'],
    frame: `${APP}/src/cart/CartPage.tsx:61:9`,
  })
})

test("a library's element is the project's component using it, where it uses it", () => {
  expect(componentOf(cart().switchButton, project)).toEqual({
    name: 'CartPage',
    path: ['CartPage', 'Switch'],
    library: 'Switch',
    frame: `${APP}/src/cart/CartPage.tsx:68:7`,
  })
})

test('without React, no component', () => {
  expect(componentOf(el('div'), project)).toBeUndefined()
})

/** The cart laid out, the picker on it; `under` is what the pointer is over. */
function picking(onPick = vi.fn()) {
  const page = cart()
  document.body.append(page.main)
  const boxes = new Map<Element, DOMRect>([
    [page.main, DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 400 })],
    [page.section, DOMRect.fromRect({ x: 10, y: 100, width: 300, height: 80 })],
    [page.h2, DOMRect.fromRect({ x: 20, y: 110, width: 200, height: 20 })],
    [page.card, DOMRect.fromRect({ x: 10, y: 200, width: 300, height: 40 })],
    [page.p, DOMRect.fromRect({ x: 20, y: 210, width: 200, height: 20 })],
  ])
  const box = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: Element) {
      // The label sits above the outline, 18 pixels high.
      if (this.classList.contains('an-path')) {
        const outline = this.parentElement?.style.transform.match(
          /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/,
        )
        const [x, y] = [Number(outline?.[1] ?? 0), Number(outline?.[2] ?? 0)]
        return DOMRect.fromRect({ x, y: y - 22, width: 160, height: 18 })
      }
      return boxes.get(this) ?? new DOMRect()
    })
  vi.useFakeTimers()
  let under: Element | null = null
  const point = vi.spyOn(document, 'elementFromPoint').mockImplementation(() => under)
  onTestFinished(() => {
    vi.useRealTimers()
    box.mockRestore()
    point.mockRestore()
    page.main.remove()
  })
  render(<ElementPicker root={page.main} onPick={onPick} onCancel={() => {}} />)
  /** The pointer moves to (x, y), over `element`, and stays there. */
  const move = (element: Element | null, x: number, y: number) =>
    act(() => {
      under = element
      fireEvent.mouseMove(document, { clientX: x, clientY: y })
      vi.advanceTimersByTime(HOVER_DWELL_MS)
    })
  const click = (element: Element, x: number, y: number) =>
    act(() => {
      under = element
      fireEvent.click(element, { clientX: x, clientY: y, detail: 1 })
    })
  return { ...page, move, click, onPick }
}

const label = () => screen.getByTestId('an-path')
const outline = () => document.querySelector<HTMLElement>('.an-hover')
const item = (name: string) => screen.getByRole('button', { name })

test('the outline is labelled with the path, the target in bold', () => {
  const { h2, move } = picking()
  move(h2, 30, 115)
  expect(label().textContent).toBe('CartSummary›h2')
  expect(item('h2').hasAttribute('data-current')).toBe(true)
  expect(item('CartSummary').hasAttribute('data-current')).toBe(false)
})

test('hovering a component of the path highlights what it renders, named in a corner', () => {
  const { h2, move } = picking()
  move(h2, 30, 115)
  act(() => {
    fireEvent.mouseEnter(item('CartSummary'))
  })
  const boxes = screen.getAllByTestId('an-component-box')
  expect(boxes).toHaveLength(1)
  expect(boxes[0]?.style.top).toBe('100px')
  expect(boxes[0]?.textContent).toBe('CartSummary')

  act(() => {
    fireEvent.mouseLeave(item('CartSummary'))
  })
  expect(screen.queryAllByTestId('an-component-box')).toHaveLength(0)
})

test('on the label, or on the way up to it, the target stays', () => {
  const { h2, p, move } = picking()
  move(h2, 30, 115)
  // Over the label (above the outline at y 110), then the band under it, over another element.
  move(null, 40, 95)
  move(p, 40, 108)
  expect(outline()?.style.transform).toBe('translate(20px, 110px)')
  expect(label().textContent).toBe('CartSummary›h2')
})

test('clicking a component of the path makes it the target, and the path climbs from there', () => {
  const { h2, section, p, move, click, onPick } = picking()
  move(h2, 30, 115)
  click(item('CartSummary'), 40, 95)

  expect(outline()?.style.transform).toBe('translate(10px, 100px)')
  expect(label().textContent).toBe('CartPage›CartSummary›section')
  expect(item('CartSummary').hasAttribute('data-current')).toBe(true)

  // Held while the pointer stays inside it: the h2 under the pointer does not take it.
  move(h2, 30, 115)
  expect(outline()?.style.transform).toBe('translate(10px, 100px)')
  // A click inside picks it, not the child under the pointer.
  click(h2, 30, 115)
  expect(onPick).toHaveBeenCalledTimes(1)
  const [picked, held] = onPick.mock.calls[0] ?? []
  expect(picked).toBe(section)
  expect(held).toBeDefined()

  // Out of it, back to hovering.
  move(p, 30, 215)
  expect(outline()?.style.transform).toBe('translate(20px, 210px)')
  expect(label().textContent).toBe('Card›p')
})

test('a held target is picked with Enter too', () => {
  const { p, card, move, click, onPick } = picking()
  move(p, 30, 215)
  click(item('Card'), 40, 195)
  expect(label().textContent).toBe('CartPage›Card›div')
  act(() => {
    fireEvent.keyDown(document, { key: 'Enter' })
  })
  expect(onPick).toHaveBeenCalledWith(card, expect.anything())
})
