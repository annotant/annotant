import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import {
  createSources,
  parseFrame,
  sourceText,
} from '../skills/annotant/scripts/lib/sources.mjs'
import { tempDir } from './helpers.mjs'

/** A page's origin: the server answers only a request from one. */
const PAGE = 'http://localhost:5173'

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** One VLQ value. @param {number} value */
function vlq(value) {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1
  let text = ''
  do {
    let digit = rest & 31
    rest >>>= 5
    if (rest) digit |= 32
    text += B64[digit]
  } while (rest)
  return text
}

/**
 * A map's `mappings` from absolute segments, per generated line:
 * `[column, source, line, column]`, 0-based.
 * @param {number[][][]} lines
 */
function encode(lines) {
  let source = 0
  let line = 0
  let column = 0
  return lines
    .map((segments) => {
      let generated = 0
      return segments
        .map(([at = 0, s = 0, l = 0, c = 0]) => {
          const text =
            vlq(at - generated) + vlq(s - source) + vlq(l - line) + vlq(c - column)
          generated = at
          source = s
          line = l
          column = c
          return text
        })
        .join(',')
    })
    .join(';')
}

/** A map whose generated line 3, from column 4, is `sources[0]`'s line 7, column 5. */
const mapOf = (/** @type {string[]} */ sources, extra = {}) => ({
  version: 3,
  sources,
  names: [],
  mappings: encode([[], [], [[4, 0, 6, 4]]]),
  ...extra,
})

const inline = (/** @type {object} */ map) =>
  `\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}`

/** A project with `src/cart/CartSummary.tsx`, and a dev server serving `files`. */
async function setup(t, /** @type {Record<string, string>} */ files = {}) {
  const root = await tempDir(t, 'annotant-sources-')
  await mkdir(path.join(root, 'src', 'cart'), { recursive: true })
  await writeFile(path.join(root, 'src', 'cart', 'CartSummary.tsx'), 'export {}\n')
  /** @type {string[]} */
  const asked = []
  const server = http.createServer((req, res) => {
    asked.push(req.url ?? '')
    const body = files[req.url ?? '']
    if (body === undefined) res.writeHead(404).end()
    else res.writeHead(200, { 'content-type': 'text/javascript' }).end(body)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  t.after(() => server.close())
  const address = server.address()
  const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
  return { root, origin, asked, sources: createSources(root) }
}

test('reads a position as the widget sends it', () => {
  assert.deepEqual(parseFrame('http://localhost:5173/src/a.tsx?t=1:7:5'), {
    url: 'http://localhost:5173/src/a.tsx?t=1',
    line: 7,
    column: 5,
  })
  assert.equal(parseFrame('nothing'), undefined)
  assert.equal(parseFrame(42), undefined)
  assert.equal(sourceText({ file: 'src/a.tsx', line: 7 }), 'src/a.tsx:7')
  assert.equal(sourceText({ file: 'src/a.tsx' }), 'src/a.tsx')
})

test("places a position through a script's inline map (Vite)", async (t) => {
  const { origin, sources } = await setup(t, {
    '/src/cart/CartSummary.tsx?t=1': `a\nb\nc${inline(mapOf(['CartSummary.tsx']))}`,
  })
  const frame = { url: `${origin}/src/cart/CartSummary.tsx?t=1`, line: 3, column: 10 }
  assert.deepEqual(await sources.place(frame, origin), {
    file: 'src/cart/CartSummary.tsx',
    line: 7,
  })
})

test('places a position through a map file next to the bundle (esbuild)', async (t) => {
  const { origin, sources } = await setup(t, {
    '/assets/main.js': 'a\nb\nc\n//# sourceMappingURL=main.js.map',
    '/assets/main.js.map': JSON.stringify(mapOf(['../src/cart/CartSummary.tsx'])),
  })
  const frame = { url: `${origin}/assets/main.js`, line: 3, column: 5 }
  assert.deepEqual(await sources.place(frame, origin), {
    file: 'src/cart/CartSummary.tsx',
    line: 7,
  })
})

test("places a position through an index map's sections (Turbopack)", async (t) => {
  const section = mapOf(['turbopack:///[project]/src/cart/CartSummary.tsx'])
  const { origin, sources } = await setup(t, {
    '/_next/chunk.js': `x${inline({
      version: 3,
      sections: [
        {
          offset: { line: 0, column: 0 },
          map: mapOf(['turbopack:///[project]/other.ts']),
        },
        { offset: { line: 10, column: 0 }, map: section },
      ],
    })}`,
  })
  const frame = { url: `${origin}/_next/chunk.js`, line: 13, column: 5 }
  assert.deepEqual(await sources.place(frame, origin), {
    file: 'src/cart/CartSummary.tsx',
    line: 7,
  })
})

test("places a Server Component's position through its chunk on disk", async (t) => {
  const { root, sources } = await setup(t)
  const chunks = path.join(root, '.next', 'server', 'chunks')
  await mkdir(chunks, { recursive: true })
  await writeFile(
    path.join(chunks, 'page.js'),
    'a\nb\nc\n//# sourceMappingURL=page.js.map',
  )
  await writeFile(
    path.join(chunks, 'page.js.map'),
    JSON.stringify(mapOf(['turbopack:///[project]/src/cart/CartSummary.tsx'])),
  )
  const url = `about://React/Server/${pathToFileURL(path.join(chunks, 'page.js')).href}?9`
  assert.deepEqual(await sources.place({ url, line: 3, column: 5 }, PAGE), {
    file: 'src/cart/CartSummary.tsx',
    line: 7,
  })
})

test("says a library's position is a library's", async (t) => {
  const { origin, sources } = await setup(t, {
    '/assets/main.js': `a\nb\nc${inline(mapOf(['../node_modules/@radix-ui/react-switch/dist/index.mjs']))}`,
  })
  assert.deepEqual(
    await sources.place({ url: `${origin}/assets/main.js`, line: 3, column: 5 }, origin),
    {
      library: true,
    },
  )
  // Vite's prebundled deps tell by their URL.
  assert.deepEqual(
    await sources.place(
      { url: `${origin}/node_modules/.vite/deps/x.js`, line: 1, column: 1 },
      origin,
    ),
    { library: true },
  )
})

test("takes React 18's files as they are, inside the project only", async (t) => {
  const { root, sources } = await setup(t)
  const file = path.join(root, 'src', 'cart', 'CartSummary.tsx')
  assert.deepEqual(await sources.place({ url: file, line: 7, column: 5 }, PAGE), {
    file: 'src/cart/CartSummary.tsx',
    line: 7,
  })
  assert.equal(
    await sources.place({ url: '/etc/hosts', line: 1, column: 1 }, PAGE),
    undefined,
  )
})

test("gives Next.js on webpack's file without its line", async (t) => {
  const { sources } = await setup(t)
  const url = 'webpack-internal:///(app-pages-browser)/./src/cart/CartSummary.tsx'
  assert.deepEqual(await sources.place({ url, line: 14, column: 5 }, PAGE), {
    file: 'src/cart/CartSummary.tsx',
  })
})

test("reads no script of another origin than the page's", async (t) => {
  const { origin, asked, sources } = await setup(t, {
    '/assets/main.js': `a\nb\nc${inline(mapOf(['../src/cart/CartSummary.tsx']))}`,
  })
  const frame = { url: `${origin}/assets/main.js`, line: 3, column: 5 }
  assert.equal(await sources.place(frame, 'http://localhost:1'), undefined)
  assert.equal(await sources.place(frame, undefined), undefined)
  assert.deepEqual(asked, [])
})

test('follows no map a script names on another origin, nor one off the disk for a chunk', async (t) => {
  const elsewhere = await setup(t, {
    '/main.js.map': JSON.stringify(mapOf(['src/cart/CartSummary.tsx'])),
  })
  const { root, origin, sources } = await setup(t, {
    '/assets/main.js': `a\nb\nc\n//# sourceMappingURL=${elsewhere.origin}/main.js.map`,
  })
  assert.equal(
    await sources.place({ url: `${origin}/assets/main.js`, line: 3, column: 5 }, origin),
    undefined,
  )
  assert.deepEqual(elsewhere.asked, [])

  const chunk = path.join(root, '.next', 'chunk.js')
  await mkdir(path.dirname(chunk), { recursive: true })
  await writeFile(chunk, `a\nb\nc\n//# sourceMappingURL=${elsewhere.origin}/main.js.map`)
  const url = `about://React/Server/${pathToFileURL(chunk).href}`
  assert.equal(await sources.place({ url, line: 3, column: 5 }, PAGE), undefined)
  assert.deepEqual(elsewhere.asked, [])
})

test('names no file outside the project, through a map or a link', async (t) => {
  const { root, origin, sources } = await setup(t, {
    '/a.js': `a\nb\nc${inline(mapOf(['file:///etc/hosts']))}`,
    '/b.js': `a\nb\nc${inline(mapOf(['../../../../../../../../etc/hosts']))}`,
    '/c.js': `a\nb\nc${inline(mapOf(['/src/linked.tsx']))}`,
  })
  const outside = await tempDir(t, 'annotant-outside-')
  await writeFile(path.join(outside, 'secret.tsx'), 'secret')
  await symlink(path.join(outside, 'secret.tsx'), path.join(root, 'src', 'linked.tsx'))
  for (const name of ['a', 'b', 'c']) {
    assert.equal(
      await sources.place({ url: `${origin}/${name}.js`, line: 3, column: 5 }, origin),
      undefined,
      name,
    )
  }
  // A chunk outside the project is not read either.
  await writeFile(
    path.join(outside, 'chunk.js'),
    `a\nb\nc${inline(mapOf(['file:///etc/hosts']))}`,
  )
  const url = `about://React/Server/${pathToFileURL(path.join(outside, 'chunk.js')).href}`
  assert.equal(await sources.place({ url, line: 3, column: 5 }, PAGE), undefined)
})

test('a map it cannot read places nothing, and says nothing of it', async (t) => {
  const { origin, sources } = await setup(t, {
    '/a.js': 'a\nb\nc\n//# sourceMappingURL=a.js.map',
    '/a.js.map': '{"version": 3, "secret": "never in an error"',
    '/b.js': 'a\nb\nc',
  })
  assert.equal(
    await sources.place({ url: `${origin}/a.js`, line: 3, column: 5 }, origin),
    undefined,
  )
  assert.equal(
    await sources.place({ url: `${origin}/b.js`, line: 3, column: 5 }, origin),
    undefined,
  )
  // Before the first mapped column, or on a line the map does not cover.
  const { sources: other, origin: second } = await setup(t, {
    '/c.js': `a\nb\nc${inline(mapOf(['../src/cart/CartSummary.tsx']))}`,
  })
  assert.equal(
    await other.place({ url: `${second}/c.js`, line: 3, column: 2 }, second),
    undefined,
  )
  assert.equal(
    await other.place({ url: `${second}/c.js`, line: 40, column: 2 }, second),
    undefined,
  )
})

test('a position Node cannot read as a path places nothing, and never throws', async (t) => {
  const { root } = await setup(t)
  /** @type {string[]} */
  const warned = []
  const sources = createSources(root, (why) => warned.push(why))
  for (const text of [
    'file://host/x.js:1:1',
    'about://React/Server/file:///a%2Fb.js:1:1',
    'file:///tmp/%2F:1:1',
  ]) {
    const frame = parseFrame(text)
    assert.ok(frame)
    assert.equal(await sources.place(frame, PAGE), undefined, text)
  }
  // A map's source with a lone `%` is no file either.
  const { origin, sources: mapped } = await setup(t, {
    '/a.js': `a\nb\nc${inline(mapOf(['../src/100%.tsx']))}`,
  })
  assert.equal(
    await mapped.place({ url: `${origin}/a.js`, line: 3, column: 5 }, origin),
    undefined,
  )
  for (const why of warned) assert.doesNotMatch(why, /secret/)
})

test('reads no pipe, and waits on none', async (t) => {
  const { root, sources } = await setup(t)
  const fifo = path.join(root, '.next', 'chunk.js')
  await mkdir(path.dirname(fifo), { recursive: true })
  execFileSync('mkfifo', [fifo])
  const url = `about://React/Server/${pathToFileURL(fifo).href}`
  assert.equal(await sources.place({ url, line: 1, column: 1 }, PAGE), undefined)
})

test('answers no request without a page, even for a file of the project', async (t) => {
  const { root, sources } = await setup(t)
  const file = path.join(root, 'src', 'cart', 'CartSummary.tsx')
  assert.equal(
    await sources.place({ url: file, line: 7, column: 5 }, undefined),
    undefined,
  )
})

test('says why a map could not be read, and nothing of what it holds', async (t) => {
  const { root, origin } = await setup(t, {
    '/a.js': 'a\nb\nc\n//# sourceMappingURL=missing.js.map',
  })
  /** @type {string[]} */
  const warned = []
  const sources = createSources(root, (why) => warned.push(why))
  assert.equal(
    await sources.place({ url: `${origin}/a.js`, line: 3, column: 5 }, origin),
    undefined,
  )
  assert.deepEqual(warned, [`could not read ${origin}/missing.js.map (HTTP 404)`])
})
