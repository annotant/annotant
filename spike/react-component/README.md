# Spike: the React component of a pointed-at element (#349)

Not to merge. The study's write-up is in the pull request's description; this
folder lets anyone run its tries again.

- `probe.js`: the run-time approach, injected in the page. From an element's
  `__reactFiber$…`: the components it is the root of, the component whose
  code writes it, where that JSX is (React 18's `_debugSource`, React 19's
  `_debugStack`), where its component is used, and the first place in the
  project's own files when the JSX is a library's. About 135 lines of code
  once formatted, comments aside.
- `sourcemap.js`: maps a React 19 position (the served code's) to the
  original file and line, through the script's source map, inline (Vite),
  in a file (esbuild) or an index map (Turbopack), and says when it could
  not (`mapped: false`, and why). About 105 lines.
- `try.mjs`: runs both on elements of a running app, with Playwright.
- `apps/cart/`: a Vite app (components, `memo`, `forwardRef`, `lazy`, a
  class, a portal, a `<div>` that is the root of three nested components,
  `memo(forwardRef(…))`, a first child that renders nothing, Radix's `Slot`
  and `Switch`); its `big.html` renders 16,000 elements, past React 19's
  limit of 10,000 stacks.
- `apps/next/`: a Next.js App Router page with Server and Client Components.

## Running it

Outside the repository (none of this is a dependency of Annotant), the cart
app on React 18, then a copy on React 19 (`react@19 react-dom@19
@types/react@19 @types/react-dom@19`, on port 5374):

```sh
mkdir /tmp/cart18 && cp -R apps/cart/. /tmp/cart18 && cd /tmp/cart18
echo '{"type":"module"}' > package.json
npm i -D react@18 react-dom@18 @types/react@18 @types/react-dom@18 vite @vitejs/plugin-react @radix-ui/react-slot @radix-ui/react-switch
npx vite --port 5373
```

Next.js: the same in a copy of `apps/next/` with `npm i next react react-dom`,
then `npx next dev` (Turbopack) or `npx next dev --webpack`. The playground
(React 19, esbuild): `npm run playground` at the repository's root, on port
5190.

Then, in another terminal, in this folder (`PLAYWRIGHT` names an installed
`playwright` package's folder when Node cannot find one by itself):

```sh
node try.mjs http://localhost:5373/ section.summary .promo .switch .price
node try.mjs http://localhost:5190/ section.hero '.actions a.btn' --json
```
