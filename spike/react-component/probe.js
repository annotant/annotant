// The run-time approach of #349: which React component an element belongs to,
// read from React DOM's fibers, with no build change. Self-contained, injected
// in the page by try.mjs. React 19's positions are those of the served code:
// `resolve` (sourcemap.js) maps them to the original files before anything is
// decided on them, such as whether a library wrote the element.
;(() => {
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

  const fiberOf = (node) => {
    for (const key in node) if (key.startsWith('__reactFiber$')) return node[key]
    return undefined
  }

  /** A type's name, memo, forwardRef and lazy unwrapped; none when anonymous. */
  const nameOf = (type) => {
    let name
    if (typeof type === 'function') name = type.displayName || type.name
    else if (type && typeof type === 'object') {
      const kind = String(type.$$typeof)
      name =
        type.displayName ||
        (kind.includes('forward_ref') && nameOf(type.render)) ||
        (kind.includes('memo') && nameOf(type.type)) ||
        (kind.includes('lazy') &&
          type._payload?._status === 1 &&
          nameOf(type._payload._result.default)) ||
        // A Server Component's info in React 19: { name, env, key, owner, stack }.
        (typeof type.name === 'string' && type.name)
    }
    // Fast Refresh's temporaries (_c, _c7) name an anonymous function; a minifier's names are one or two letters.
    return name && !/^_c\d*$/.test(name) && name.length > 2 ? name : undefined
  }
  const fiberName = (fiber) => nameOf(fiber.elementType) || nameOf(fiber.type)
  const isFiber = (owner) => typeof owner.tag === 'number'
  // An owner is a fiber, or a Server Component's info ({ name, env }) in React 19.
  const ownerName = (owner) => (isFiber(owner) ? fiberName(owner) : nameOf(owner))

  /**
   * Where the JSX of `fiber` was written, and in which function: React ≤ 18's
   * _debugSource (no function), or React 19's _debugStack: after its message
   * ("Error: react-stack-top-frame"), a frame of React's jsx() (jsxDEV,
   * createElement…), then one of the render function that called it.
   */
  const served = (fiber) => {
    const source = fiber._debugSource
    if (source)
      return {
        file: source.fileName,
        line: source.lineNumber,
        column: source.columnNumber,
        via: '_debugSource',
      }
    const stack = fiber._debugStack?.stack
    const frame =
      typeof stack === 'string'
        ? stack.split('\n').filter((line) => /^\s*at /.test(line))[1]
        : undefined
    const match =
      frame && /^\s*at (?:new )?(?:([\w$.<>]+) \()?(\S+?):(\d+):(\d+)\)?\s*$/.exec(frame)
    // Past 10,000 elements in a second, React 19 gives them all one shared stack, with no place in it.
    if (!match || /react_stack_bottom_frame|UnknownOwner/.test(frame)) return undefined
    const [, fn, file, line, column] = match
    // A class's `render` dropped: its name is the class's.
    return {
      file,
      line: Number(line),
      column: Number(column),
      via: '_debugStack',
      in: nameOf({ displayName: fn?.replace(/\.render$/, '') }),
    }
  }

  // On the original file: a bundle or a chunk mixes the project's code and its libraries'.
  const fromLibrary = (at) => /\/node_modules\//.test(at.file)

  /** The first host fiber under `fiber`, depth first (a child rendering nothing skipped), through portals. */
  const firstHost = (fiber) => {
    for (let child = fiber.child; child; child = child.sibling) {
      if (HOSTS.has(child.tag)) return child
      const found = firstHost(child)
      if (found) return found
    }
    return undefined
  }

  /**
   * Describes the component of `element`. `resolve(at)` maps a served position
   * to its original file ({ ...at, mapped }); without it, positions stay served.
   */
  window.__probe = async (element, resolve = async (at) => at) => {
    const writtenAt = async (fiber) => {
      const at = served(fiber)
      return at && (at.via === '_debugStack' ? resolve(at) : at)
    }
    const host = fiberOf(element)
    if (!host) return { react: false }

    // The components this element is the root of: those above it with no other host node first.
    const roots = []
    for (
      let fiber = host.return;
      fiber && !HOSTS.has(fiber.tag) && firstHost(fiber) === host;
      fiber = fiber.return
    ) {
      if (!COMPONENT.has(fiber.tag)) continue
      // A memo's two fibers (its inner component, then MemoComponent) count once: the outer one, which has the use's place.
      const last = roots[roots.length - 1]
      if (fiber.tag === 14 && last && fiber.elementType?.type === last.elementType)
        roots[roots.length - 1] = fiber
      else roots.push(fiber)
    }

    // Who wrote this element's JSX (its owner), then their owners.
    const owners = []
    for (
      let owner = host._debugOwner;
      owner && owners.length < 20;
      owner = owner._debugOwner ?? owner.owner
    )
      owners.push(owner)

    const at = await writtenAt(host)
    // React 19 names the function the JSX is in, which a library's cloneElement (Radix's Slot) does not change.
    const component = at?.in ?? (owners[0] && ownerName(owners[0]))

    // The JSX written in a library's file, or not compiled with its source: climb to the first component used from the project's files.
    let project
    if (at && !fromLibrary(at)) project = { component, ...at }
    else
      for (const owner of owners.filter(isFiber)) {
        const used = await writtenAt(owner)
        if (used && !fromLibrary(used)) {
          project = {
            component: used.in ?? (owner._debugOwner && ownerName(owner._debugOwner)),
            library: fiberName(owner),
            ...used,
          }
          break
        }
      }

    // A component's root: where that component is used says more than its own JSX (every <Link> shares one).
    const root = roots[0]
    const used = root && (await writtenAt(root))

    return {
      react: true,
      tag: element.tagName.toLowerCase(),
      rootOf: roots.map((fiber) => fiberName(fiber) ?? '(anonymous)'),
      component,
      writtenAt: at,
      usedAt: used && {
        component: used.in ?? (root._debugOwner && ownerName(root._debugOwner)),
        ...used,
      },
      project,
      owners: owners.map((owner) =>
        isFiber(owner) ? fiberName(owner) : `${owner.name} [${owner.env}]`,
      ),
      serverInfo: (host._debugInfo ?? [])
        .concat(...roots.map((fiber) => fiber._debugInfo ?? []))
        .map((info) => info.name && `${info.name} [${info.env}]`)
        .filter(Boolean),
    }
  }
})()
