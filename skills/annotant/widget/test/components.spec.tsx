import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import { ElementPicker, HOVER_DWELL_MS } from '../src/overlays'
import { askFrames, lookupFrame } from '../src/frames'
import { componentOf, pathOf, renderedBy } from '../src/react'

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
  /** A component wrapped in `memo` (two fibers) or `forwardRef`. */
  wrap?: 'memo' | 'forwardRef'
  /** Written by a Server Component of this name (React 19, Next.js). */
  server?: string
  children?: Spec[]
}

/** Where `at` points, as React 18 gives it: the original file, none in a library's (compiled without it). */
function source18(where: string) {
  const match = /^(.*):(\d+):(\d+)$/.exec(where)
  if (!match || where.includes('/node_modules/')) return null
  const [, url = '', line, column] = match
  return {
    fileName: `/app${url.slice(APP.length)}`,
    lineNumber: Number(line),
    columnNumber: Number(column),
  }
}

/**
 * The fibers of `spec`, as React DOM would leave them: each element holds its
 * fiber, and its children elements in the DOM. Returns the root fiber.
 */
function build(spec: Spec, { react18 = false } = {}) {
  const byName = new Map<string, FakeFiber>()
  const owned: [FakeFiber, string][] = []
  const fiberFor = (type: unknown, tag: number, parent: FakeFiber | null): FakeFiber => ({
    tag,
    type,
    elementType: type,
    return: parent,
    child: null,
    sibling: null,
    alternate: null,
    stateNode: null,
    _debugOwner: null,
  })
  const walk = (node: Spec, parent: FakeFiber | null, dom: HTMLElement | null) => {
    const host = typeof node.of === 'string' ? undefined : node.of
    const body = typeof node.of === 'string' ? named(node.of) : undefined
    let fiber: FakeFiber
    // The fiber whose render writes the children: a memo's inner one.
    let renderer: FakeFiber
    if (host) {
      fiber = renderer = {
        ...fiberFor(host.tagName.toLowerCase(), 5, parent),
        stateNode: host,
      }
    } else if (node.wrap === 'forwardRef') {
      const type = { $$typeof: Symbol.for('react.forward_ref'), render: body }
      fiber = renderer = fiberFor(type, 11, parent)
    } else if (node.wrap === 'memo') {
      fiber = fiberFor({ $$typeof: Symbol.for('react.memo'), type: body }, 14, parent)
      renderer = fiberFor(body, 0, fiber)
      fiber.child = renderer
    } else fiber = renderer = fiberFor(body, 0, parent)
    if (node.at) {
      const split = node.at.indexOf('@')
      const [fn, where] = [node.at.slice(0, split), node.at.slice(split + 1)]
      Object.assign(
        fiber,
        react18 ? { _debugSource: source18(where) } : { _debugStack: stack(fn, where) },
      )
    } else if (react18) Object.assign(fiber, { _debugSource: null })
    if (node.owner) owned.push([fiber, node.owner])
    if (node.server)
      Object.assign(fiber, { _debugOwner: { name: node.server, env: 'Server' } })
    if (host) {
      Object.assign(host, { __reactFiber$test: fiber })
      fibers.set(host, fiber)
      dom?.append(host)
    } else if (typeof node.of === 'string') byName.set(node.of, renderer)
    let last: FakeFiber | null = null
    for (const child of node.children ?? []) {
      const built = walk(child, renderer, host ?? dom)
      if (last) last.sibling = built
      else renderer.child = built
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
function cart({
  react18 = false,
  wrap = false,
}: { react18?: boolean; wrap?: boolean } = {}) {
  const main = el('main')
  const section = el('section')
  const h2 = el('h2', 'Your cart')
  const card = el('div')
  const p = el('p', 'Free shipping')
  const switchButton = el('button')
  const slotted = el('button', 'Checkout')
  build(
    {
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
                  ...(wrap ? { wrap: 'memo' as const } : {}),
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
                  ...(wrap ? { wrap: 'forwardRef' as const } : {}),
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
    },
    { react18 },
  )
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
  // The server is not asked: what it would say is each test's `lookup`.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<never>(() => {})),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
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
      // The label is 160 by 18 pixels, placed from the outline's padding box, inside its 2px border.
      if (this instanceof HTMLElement && this.classList.contains('an-path')) {
        const outline = this.parentElement?.style.transform.match(
          /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/,
        )
        const [x, y] = [Number(outline?.[1] ?? 0), Number(outline?.[2] ?? 0)]
        return DOMRect.fromRect({
          x: x + 2 + (Number.parseFloat(this.style.left) || 0),
          y: y + 2 + (Number.parseFloat(this.style.top) || 0),
          width: 160,
          height: 18,
        })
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
  return { ...page, boxes, move, click, onPick }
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

test('with no room above the outline, the label goes below it, and the way to it with it', () => {
  const { h2, p, boxes, move } = picking()
  boxes.set(h2, DOMRect.fromRect({ x: 20, y: 4, width: 60, height: 20 }))
  move(h2, 30, 10)
  expect(label().getBoundingClientRect().top).toBe(26)

  // Over the label, then the band above it, over another element: the target stays.
  move(null, 40, 35)
  move(p, 40, 22)
  expect(outline()?.style.transform).toBe('translate(20px, 4px)')
  // Under the label, the band is gone.
  move(p, 40, 48)
  expect(outline()?.style.transform).toBe('translate(20px, 210px)')
  // Above the band too, on the outlined element itself.
  move(h2, 30, 10)
  move(p, 40, 15)
  expect(outline()?.style.transform).toBe('translate(20px, 210px)')
})

test('with no room above nor below the outline, the label goes to the top of the viewport', () => {
  const { section, boxes, move } = picking()
  boxes.set(
    section,
    DOMRect.fromRect({ x: 10, y: 0, width: 300, height: window.innerHeight }),
  )
  move(section, 30, 300)
  expect(label().getBoundingClientRect().top).toBe(0)
  expect(label().hasAttribute('data-below')).toBe(false)
})

test('scrolled to the top of the viewport, the label moves below the outline', () => {
  const { h2, boxes, move } = picking()
  move(h2, 30, 115)
  expect(label().getBoundingClientRect().top).toBe(90)
  boxes.set(h2, DOMRect.fromRect({ x: 20, y: 4, width: 60, height: 20 }))
  act(() => {
    fireEvent.scroll(document)
  })
  expect(label().getBoundingClientRect().top).toBe(26)
})

test('the label ends inside the viewport, left of its scrollbar, and starts inside it', () => {
  const { h2, boxes, move } = picking()
  const width = window.innerWidth - 15
  const scrollbar = vi
    .spyOn(document.documentElement, 'clientWidth', 'get')
    .mockReturnValue(width)
  onTestFinished(() => scrollbar.mockRestore())
  boxes.set(h2, DOMRect.fromRect({ x: width - 30, y: 110, width: 20, height: 20 }))
  move(h2, width - 20, 115)
  expect(label().getBoundingClientRect().right).toBe(width)
  expect(label().getBoundingClientRect().top).toBe(90)

  boxes.set(h2, DOMRect.fromRect({ x: -50, y: 110, width: 200, height: 20 }))
  act(() => {
    fireEvent.scroll(document)
  })
  expect(label().getBoundingClientRect().left).toBe(0)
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

test('a memo and a forwardRef component: named once, as the reader wrote them', () => {
  const page = cart({ wrap: true })
  expect(labelOf(page.section)).toBe('CartPage › CartSummary › section')
  expect(labelOf(page.h2)).toBe('CartSummary › h2')
  expect(labelOf(page.p)).toBe('Card › p')
  expect(componentOf(page.section, project)).toMatchObject({
    name: 'CartSummary',
    root: true,
    usedIn: 'CartPage',
    usedFrame: `${APP}/src/cart/CartPage.tsx:51:7`,
  })
})

test("React 18: a library's JSX has no source, and its components still show as one", () => {
  const page = cart({ react18: true })
  expect(labelOf(page.h2)).toBe('CartSummary › h2')
  expect(labelOf(page.switchButton)).toBe('CartPage › Switch › button')
  expect(componentOf(page.switchButton, project)).toEqual({
    name: 'CartPage',
    path: ['CartPage', 'Switch'],
    library: 'Switch',
    frame: '/app/src/cart/CartPage.tsx:68:7',
  })
})

test('an element a Server Component wrote: its name, and its chunk to place', () => {
  const h3 = el('h3', 'Huila')
  const other = el('p')
  const layout = el('div')
  build({
    of: 'Layout',
    children: [
      {
        of: layout,
        owner: 'Layout',
        at: `Layout@${APP}/app/layout.tsx:5:3`,
        children: [
          {
            of: h3,
            server: 'ProductCard',
            at: 'ProductCard@about://React/Server/file:///app/.next/server/chunks/page.js?9:60:264',
          },
          { of: other, owner: 'Layout', at: `Layout@${APP}/app/layout.tsx:6:3` },
        ],
      },
    ],
  })
  expect(labelOf(h3)).toBe('Layout › ProductCard › h3')
  expect(componentOf(h3, project)).toMatchObject({
    name: 'ProductCard',
    frame: 'about://React/Server/file:///app/.next/server/chunks/page.js?9:60:264',
  })
})

/** A bare fiber, for a tree built by hand. */
const fiber = (
  tag: number,
  kind: unknown,
  parent: FakeFiber | null,
  node: unknown = null,
) =>
  ({
    tag,
    type: kind,
    elementType: kind,
    return: parent,
    child: null,
    sibling: null,
    alternate: null,
    stateNode: node,
  }) as FakeFiber

test('a fiber of an earlier render: what is on screen now is read', () => {
  const list = el('ul')
  const rows = [el('li', 'One'), el('li', 'Two'), el('li', 'Three')]
  list.append(...rows)
  const type = named('List')
  // Two roots: the one on screen, and the earlier render's.
  const fiberRoot = { current: null as unknown }
  const root = fiber(3, null, null, fiberRoot)
  const earlier = fiber(3, null, null, fiberRoot)
  fiberRoot.current = root
  Object.assign(root, { alternate: earlier })
  Object.assign(earlier, { alternate: root })
  const now = fiber(0, type, root)
  const then = fiber(0, type, earlier)
  Object.assign(now, { alternate: then })
  Object.assign(then, { alternate: now })
  root.child = now
  earlier.child = then
  /** `parent`'s children, one per row, the first `count`. */
  const children = (parent: FakeFiber, count: number) => {
    const made = rows.slice(0, count).map((row) => {
      const li = fiber(5, 'li', parent, row)
      Object.assign(li, {
        _debugOwner: parent,
        _debugStack: stack('List', `${APP}/src/List.tsx:3:5`),
      })
      return li
    })
    made.forEach((child, i) => (child.sibling = made[i + 1] ?? null))
    parent.child = made[0] ?? null
    return made
  }
  const current = children(now, 3)
  const stale = children(then, 2)
  stale.forEach((child, i) => {
    Object.assign(child, { alternate: current[i] })
    Object.assign(current[i] ?? {}, { alternate: child })
  })
  // React DOM keeps on each node the fiber it was created with: the earlier render's.
  stale.forEach((child, i) => Object.assign(rows[i] ?? {}, { __reactFiber$test: child }))
  expect(renderedBy({ fiber: then })).toHaveLength(3)
  expect(labelOf(rows[0] ?? el('li'))).toBe('List › li')
})

test("the label's item clicked keeps the focus as the path grows, and Enter then picks it", () => {
  const { p, main, move, click, onPick } = picking()
  move(p, 30, 215)
  click(item('Card'), 40, 195)
  const button = item('CartPage')
  button.focus()
  // Held, CartPage renders only its <main>: App comes before it in the label.
  click(button, 10, 195)
  expect(screen.getByTestId('an-path').textContent).toBe('App›CartPage›main')
  expect(document.activeElement?.textContent).toBe('CartPage')
  act(() => {
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Enter' })
  })
  expect(onPick).toHaveBeenCalledWith(main, expect.anything())
})

test('a request for places that fails is asked again, later', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const frame = `${APP}/assets/retry.js:1:1`
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
  )
  await askFrames([frame])
  expect(lookupFrame(frame)).toBeUndefined()

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ frames: [{ library: true }] }))),
  )
  // Too soon after the failure: not asked.
  await askFrames([frame])
  expect(lookupFrame(frame)).toBeUndefined()
  vi.setSystemTime(Date.now() + 11_000)
  await askFrames([frame])
  expect(lookupFrame(frame)).toBe('library')
})
