// The React component an element of the page belongs to, read from React DOM's
// fibers on a dev server, with no build change (#349, #351). A page without
// React gives nothing: the tag alone, as before. A production build has no
// `_debugOwner` nor positions, and its names are minified: nothing is sent,
// and the label shows what names are left.
import type { ReviewComponent } from './domain'

/** A fiber, as much of it as is read here: React's internals, never written. */
interface Fiber {
  tag: number
  type: unknown
  elementType: unknown
  return: Fiber | null
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
  stateNode: unknown
}

// React's debug fields, on a dev build only: `_debugOwner`, a fiber or a
// Server Component's info (`{ name, env }`) in React 19; React 19's
// `_debugStack`, an Error made where the element's JSX ran; React ≤ 18's
// `_debugSource`, `{ fileName, lineNumber, columnNumber }` of the JSX.
const ownerOf = (value: unknown) => prop(value, '_debugOwner')

/** A component the reader may hold as the target: a fiber, opaque to the rest of the widget. */
export type HeldComponent = { readonly fiber: Fiber }

// Fiber tags (ReactWorkTags), the same from React 17 to 19.
const COMPONENT = new Set([
  0, // FunctionComponent
  1, // ClassComponent
  2, // IndeterminateComponent, React ≤ 18
  11, // ForwardRef
  14, // MemoComponent
  15, // SimpleMemoComponent
  16, // LazyComponent
])
// HostComponent, and React 19's HostHoistable and HostSingleton.
const HOSTS = new Set([5, 26, 27])
const HOST_ROOT = 3
const TEXT = 6
const MEMO = 14

/** The most fibers a walk visits: a page's tree may be huge, a label is not. */
const MAX_WALK = 2000

/** A field of a value React made, if it is an object or a function. */
function prop(value: unknown, key: string): unknown {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
    ? Reflect.get(value, key)
    : undefined
}

const isFiber = (value: unknown): value is Fiber =>
  typeof value === 'object' &&
  value !== null &&
  'tag' in value &&
  typeof value.tag === 'number' &&
  'return' in value

/**
 * The fiber React DOM keeps on `node`, under a key of its own
 * (`__reactFiber$…`): the one it was created with, which may be the tree of
 * an earlier render. The current one is read instead.
 */
function fiberOf(node: Node): Fiber | undefined {
  for (const key of Object.keys(node)) {
    if (!key.startsWith('__reactFiber$')) continue
    const fiber: unknown = Reflect.get(node, key)
    return isFiber(fiber) ? currentOf(fiber) : undefined
  }
  return undefined
}

/**
 * Of a fiber and its `alternate`, the one in the tree on screen: the other
 * holds the children of an earlier render. React's own way
 * (`findCurrentFiberUsingSlowPath`): climb both until a parent's children
 * tell them apart, or to the root, which knows its current fiber. The fiber
 * itself when it cannot tell (unmounted).
 */
function currentOf(fiber: Fiber): Fiber {
  const alternate = fiber.alternate
  if (!alternate) return fiber
  let a: Fiber = fiber
  let b: Fiber = alternate
  for (let visited = 0; visited < MAX_WALK; visited++) {
    const parentA = a.return
    if (!parentA) break
    const parentB = parentA.alternate
    if (!parentB) {
      // Both are under a parent that has no other: climb on from it.
      if (!parentA.return) break
      a = b = parentA.return
      continue
    }
    if (parentA.child === parentB.child) {
      // The same children on both sides: the one found among them is current.
      for (let child = parentA.child; child; child = child.sibling) {
        // `a` climbed from `fiber`, `b` from its alternate.
        if (child === a) return fiber
        if (child === b) return alternate
      }
      return fiber
    }
    if (a.return !== b.return) {
      a = parentA
      b = parentB
      continue
    }
    const underA = childOf(parentA, a, b)
    if (underA) {
      ;[a, b] = underA === a ? [parentA, parentB] : [parentB, parentA]
      continue
    }
    const underB = childOf(parentB, a, b)
    if (!underB) return fiber
    ;[a, b] = underB === a ? [parentB, parentA] : [parentA, parentB]
  }
  if (a.tag !== HOST_ROOT) return fiber
  // The root's FiberRoot knows which of its two fibers is current.
  return prop(a.stateNode, 'current') === a ? fiber : alternate
}

/** `a` or `b`, whichever is a child of `parent`. */
function childOf(parent: Fiber, a: Fiber, b: Fiber) {
  for (let child = parent.child; child; child = child.sibling) {
    if (child === a || child === b) return child
  }
  return undefined
}

/** The same fiber: React swaps each with its `alternate` on every render. */
const same = (a: Fiber | undefined | null, b: unknown) =>
  !!a && (a === b || (!!b && a.alternate === b))

/**
 * A type's name, memo, forwardRef and lazy unwrapped; none when anonymous,
 * Fast Refresh's temporaries (`_c`, `_c7`) or a minifier's (two letters or
 * fewer). `Slot.Slot` is `Slot`.
 */
function nameOf(type: unknown, depth = 0): string | undefined {
  if (depth > 3) return undefined
  let name: unknown
  if (typeof type === 'function') name = prop(type, 'displayName') || prop(type, 'name')
  else if (typeof type === 'object' && type !== null) {
    const kind = String(prop(type, '$$typeof'))
    const payload = prop(type, '_payload')
    name =
      prop(type, 'displayName') ||
      (kind.includes('forward_ref') && nameOf(prop(type, 'render'), depth + 1)) ||
      (kind.includes('memo') && nameOf(prop(type, 'type'), depth + 1)) ||
      (kind.includes('lazy') &&
        prop(payload, '_status') === 1 &&
        nameOf(prop(prop(payload, '_result'), 'default'), depth + 1)) ||
      // A Server Component's info in React 19: { name, env, key, owner, stack }.
      prop(type, 'name')
  }
  if (typeof name !== 'string') return undefined
  const twice = /^([\w$]+)\.\1$/.exec(name)
  const kept = twice?.[1] ?? name
  return /^_c\d*$/.test(kept) || kept.length <= 2 ? undefined : kept
}

const fiberName = (fiber: Fiber) => nameOf(fiber.elementType) ?? nameOf(fiber.type)

/** An owner's name: a fiber's, or a Server Component's (`{ name, env: 'Server' }`). */
const ownerName = (owner: unknown) =>
  isFiber(owner) ? fiberName(owner) : nameOf({ displayName: prop(owner, 'name') })

/** Where a fiber's JSX was written, as served, and the function it is in (React 19). */
interface Frame {
  file: string
  line: number
  column: number
  in?: string
}

const frameKey = (at: Frame) => `${at.file}:${at.line}:${at.column}`

// A frame of V8's stacks (`    at Name (url:1:2)`, `    at url:1:2`), and of
// Firefox's and Safari's (`Name@url:1:2`).
const V8_FRAME = /^\s*at (?:new )?(?:([\w$.<>]+) \()?(\S+?):(\d+):(\d+)\)?\s*$/
const OTHER_FRAME = /^([\w$.<>/]*)@(\S+?):(\d+):(\d+)$/

/**
 * Where the JSX of `fiber` was written, and in which function: React ≤ 18's
 * `_debugSource` (no function), or React 19's `_debugStack`: a frame of
 * React's jsx(), then one of the render function that called it. None past
 * React 19's limit (10,000 elements in a second share one stack,
 * `UnknownOwner`).
 */
function served(fiber: Fiber): Frame | undefined {
  const source = prop(fiber, '_debugSource')
  const file = prop(source, 'fileName')
  const line = prop(source, 'lineNumber')
  if (typeof file === 'string' && typeof line === 'number') {
    const column = prop(source, 'columnNumber')
    return { file, line, column: typeof column === 'number' ? column : 1 }
  }
  const stack = prop(prop(fiber, '_debugStack'), 'stack')
  if (typeof stack !== 'string') return undefined
  const frames = stack
    .split('\n')
    .map((text) => V8_FRAME.exec(text) ?? OTHER_FRAME.exec(text))
    .filter((match) => !!match)
  const match = frames[1]
  if (!match || /react_stack_bottom_frame|UnknownOwner/.test(match[0])) return undefined
  const [, fn, url = '', at = '', column = ''] = match
  // A class's `render`: its name is the class's.
  const name = nameOf({ displayName: fn?.replace(/\.render$/, '') })
  return {
    file: url,
    line: Number(at),
    column: Number(column),
    ...(name ? { in: name } : {}),
  }
}

/** Whether a fiber is React 19's: its JSX frames are served positions, to map. */
const isReact19 = (fiber: Fiber) => '_debugStack' in fiber

/**
 * Whether a served position is in a library's file, the project's, or not
 * known yet: `lookup` answers for a position the URL alone does not tell (a
 * bundle mixes both), once the server mapped it.
 */
export type Lookup = (frame: string) => 'library' | 'project' | undefined

type Kind = 'library' | 'project' | 'transparent'

function fileKind(at: Frame, lookup: Lookup, pending: Set<string>) {
  if (/\/node_modules\//.test(at.file)) return 'library'
  // React 18's: the original file, already.
  if (!/^[a-z][\w+.-]+:/i.test(at.file)) return 'project'
  const key = frameKey(at)
  const known = lookup(key)
  if (!known) pending.add(key)
  return known
}

/** The fibers under `owner` whose JSX it wrote, the first `count` of them, depth first. */
function ownedBy(fiber: Fiber, count: number): Fiber[] {
  const owner = currentOf(fiber)
  const found: Fiber[] = []
  const stack = owner.child ? [owner.child] : []
  let visited = 0
  while (stack.length && found.length < count && visited++ < MAX_WALK) {
    const next = stack.pop()
    if (!next) break
    if (same(owner, ownerOf(next))) found.push(next)
    if (next.sibling) stack.push(next.sibling)
    if (next.child) stack.push(next.child)
  }
  return found
}

/** Whether `a` and `b` name the same component: `Slot` and `Slot.Slot`, a class and its `render`. */
const sameName = (a: string, b: string) => a.split('.').pop() === b.split('.').pop()

/**
 * Where a component's code is: a library's (the JSX it writes is under
 * `node_modules`), the project's, or transparent: it writes no JSX of its own
 * (a provider rendering its `children`). An element `cloneElement` made keeps
 * the frame of where it was written: a frame naming another function does
 * not count.
 */
function kindOf(
  renderer: Fiber,
  name: string,
  lookup: Lookup,
  pending: Set<string>,
): Kind {
  const owned = ownedBy(renderer, 3)
  if (!owned.length) return 'transparent'
  let framed = false
  let unknown = false
  for (const fiber of owned) {
    const at = served(fiber)
    if (!at) continue
    framed = true
    if (at.in && !sameName(at.in, name)) continue
    const kind = fileKind(at, lookup, pending)
    if (kind) return kind
    unknown = true
  }
  // Not mapped yet: the project's, until the server says.
  if (unknown) return 'project'
  if (framed) return 'transparent'
  // React 18 compiles a library's JSX without its source; React 19 past its limit has no frame at all.
  return owned.some(isReact19) ? 'project' : 'library'
}

/** The host nodes `fiber` renders at its top: elements and texts, not their children; through portals. */
function hostsOf(fiber: Fiber): Node[] {
  const found: Node[] = []
  let visited = 0
  const walk = (parent: Fiber) => {
    for (let child = parent.child; child; child = child.sibling) {
      if (visited++ > MAX_WALK) return
      if (
        (HOSTS.has(child.tag) || child.tag === TEXT) &&
        child.stateNode instanceof Node
      ) {
        found.push(child.stateNode)
      } else walk(child)
    }
  }
  walk(currentOf(fiber))
  return found
}

/** The elements a component renders at its top, for its outline. */
export const renderedBy = (held: HeldComponent): Element[] =>
  hostsOf(held.fiber).filter((node): node is Element => node instanceof Element)

/** Whether `fiber` renders exactly `targets`, nothing around them. */
function rendersOnly(fiber: Fiber, targets: Node[]) {
  const hosts = hostsOf(fiber)
  return hosts.length === targets.length && hosts.every((node, i) => node === targets[i])
}

/** A component on the path, inner first while it is built. */
interface Step {
  name: string
  /** The fiber that stands for it: a memo's outer one, which has its use's place. */
  fiber: Fiber
  kind: Kind
}

/** An item of the outline's label: a component, or the target element's tag. */
export interface PathItem {
  name: string
  /** A component's; none for the tag, and for a Server Component (no fiber in the page). */
  component?: HeldComponent
  /** The tag's: the element itself. */
  element?: Element
  /** The current target, in bold. */
  current: boolean
}

export interface ComponentPath {
  items: PathItem[]
  /** Served positions `lookup` did not know: the server maps them, then the path is drawn again. */
  pending: string[]
}

/** The steps from the host fiber `host` up, inner first; see `pathOf`. */
function stepsFrom(
  host: Fiber,
  held: Fiber | undefined,
  targets: Node[],
  lookup: Lookup,
  pending: Set<string>,
) {
  const steps: Step[] = []
  // Below the component held, every one is on the way: they render part of it.
  let reached = !held
  let stopped = false
  let visited = 0
  for (let fiber = host.return; fiber && visited++ < MAX_WALK; fiber = fiber.return) {
    if (!COMPONENT.has(fiber.tag)) continue
    // A memo's two fibers (its inner component, then MemoComponent) count once, as the outer one.
    const outer =
      fiber.return?.tag === MEMO &&
      prop(fiber.return.elementType, 'type') === fiber.elementType
        ? fiber.return
        : fiber
    const renderer = fiber
    // The loop goes on from the outer one.
    fiber = outer
    const name = fiberName(outer) ?? fiberName(renderer)
    if (!name) continue
    if (held && (same(held, outer) || same(held, renderer))) reached = true
    const kind = kindOf(renderer, name, lookup, pending)
    steps.push({ name, fiber: outer, kind })
    if (kind === 'project' && reached && !rendersOnly(outer, targets)) {
      stopped = true
      break
    }
  }
  // A component that writes no JSX inside a library's is that library's (Radix's SlotClone).
  for (let i = steps.length - 2; i >= 0; i--) {
    const step = steps[i]
    if (step?.kind === 'transparent' && steps[i + 1]?.kind === 'library')
      step.kind = 'library'
  }
  // A run of library components is one item, the outermost: the one the project uses.
  const kept = steps.filter(
    (step, i) => step.kind !== 'library' || steps[i + 1]?.kind !== 'library',
  )
  // Past the app's root, a library's components are no one's use in the project (a framework's).
  if (!stopped && kept.at(-1)?.kind === 'library') kept.pop()
  return kept
}

/**
 * The outline's label for `element`: its components from the outer one to the
 * element's tag, following the render tree (the wrapper the reader sees, such
 * as `Card`). It climbs to the first component of the project that renders
 * more than the target, so the reader can always climb one level; those
 * rendering only the target are on the way. With `held`, the target is that
 * component, all it renders: `element` is the first of it.
 */
export function pathOf(
  element: Element,
  lookup: Lookup,
  held?: HeldComponent,
): ComponentPath {
  const tag = element.tagName.toLowerCase()
  const host = fiberOf(element)
  if (!host || !HOSTS.has(host.tag)) {
    return { items: [{ name: tag, element, current: true }], pending: [] }
  }
  const targets = held ? hostsOf(held.fiber) : [element]
  const pending = new Set<string>()
  const steps = stepsFrom(host, held?.fiber, targets, lookup, pending)
  const items: PathItem[] = steps.toReversed().map((step) => ({
    name: step.name,
    component: { fiber: step.fiber },
    current: !!held && same(held.fiber, step.fiber),
  }))
  // A Server Component wrote it: no fiber in the page, its name only (React 19).
  const owner = ownerOf(host)
  const server = owner && !isFiber(owner) ? ownerName(owner) : undefined
  if (server && !items.some((item) => item.name === server)) {
    items.push({ name: server, current: false })
  }
  // A component rendering several elements is the target alone: no tag after it.
  if (!held || targets.length === 1) {
    items.push({ name: tag, element, current: !held })
  }
  // Asked now, those `componentOf` reads are known by the time the reader picks.
  componentOf(element, lookup, held, pending, false)
  return { items, pending: [...pending] }
}

/** The first element a component renders: the target picked for it. */
export const firstElementOf = (held: HeldComponent) => renderedBy(held)[0]

/**
 * What a picked element's comment carries about its component: the one whose
 * code writes its JSX (its owner, not its parent in the tree) and where, or
 * for a library's, the project's component that uses it; whether it is that
 * component's root, and where it is used. The positions are served ones: the
 * server maps them. None without React.
 */
export function componentOf(
  element: Element,
  lookup: Lookup,
  held?: HeldComponent,
  pending = new Set<string>(),
  withPath = true,
): ReviewComponent | undefined {
  const host = fiberOf(element)
  if (!host || !HOSTS.has(host.tag)) return undefined
  const path = withPath
    ? pathOf(element, lookup, held)
        .items.filter((item) => !item.element)
        .map((item) => item.name)
    : []

  // Who wrote this element's JSX (its owner), then their owners.
  const owners: unknown[] = []
  for (
    let owner = ownerOf(host);
    owner && owners.length < 20;
    owner = isFiber(owner) ? ownerOf(owner) : prop(owner, 'owner')
  )
    owners.push(owner)

  const at = served(host)
  let name = at?.in ?? ownerName(owners[0])
  let frame: Frame | undefined
  let library: string | undefined
  if (at && fileKind(at, lookup, pending) !== 'library') frame = at
  else {
    // A library's JSX, or none past React 19's limit: the first owner used from the project's files.
    for (const owner of owners.filter(isFiber)) {
      const used = served(owner)
      if (!used || fileKind(used, lookup, pending) === 'library') continue
      name = used.in ?? ownerName(ownerOf(owner))
      frame = used
      if (at || !isReact19(host)) library = fiberName(owner)
      break
    }
  }
  if (!name) return undefined

  // The component it is the root of, the project's: where it is used says more than its own JSX.
  const root = held?.fiber ?? rootOf(host, lookup, pending)
  const rootName = root && fiberName(root)
  const isRoot = !!root && !library && (held ? true : rootName === name)
  const used = isRoot && root ? served(root) : undefined
  const usedIn = used && (used.in ?? ownerName(ownerOf(root)))
  // Held, the component's own JSX, not that of a component it renders first.
  if (held && isRoot && rootName) {
    const own = ownedBy(rendererOf(held.fiber), 3)
      .map(served)
      .find((written) => written && (!written.in || sameName(written.in, rootName)))
    if (own) frame = own
  }
  return {
    name: held && isRoot && rootName ? rootName : name,
    ...(isRoot ? { root: true as const } : {}),
    path,
    ...(library && library !== name ? { library } : {}),
    ...(frame ? { frame: frameKey(frame) } : {}),
    ...(usedIn && used ? { usedIn, usedFrame: frameKey(used) } : {}),
  }
}

/** The fiber that renders a component: a memo's inner one. */
function rendererOf(fiber: Fiber) {
  const inner = fiber.child
  return fiber.tag === MEMO &&
    inner &&
    prop(fiber.elementType, 'type') === inner.elementType
    ? inner
    : fiber
}

/** The innermost component of the project whose root `host` is, if any: its memo's outer fiber, which has its use's place. */
function rootOf(host: Fiber, lookup: Lookup, pending: Set<string>) {
  const node = host.stateNode
  if (!(node instanceof Node)) return undefined
  let visited = 0
  for (let fiber = host.return; fiber && visited++ < MAX_WALK; fiber = fiber.return) {
    if (HOSTS.has(fiber.tag)) return undefined
    if (!COMPONENT.has(fiber.tag)) continue
    if (!rendersOnly(fiber, [node])) return undefined
    const name = fiberName(fiber)
    if (name && kindOf(fiber, name, lookup, pending) === 'project') {
      const outer = fiber.return
      return outer?.tag === MEMO && prop(outer.elementType, 'type') === fiber.elementType
        ? outer
        : fiber
    }
  }
  return undefined
}
