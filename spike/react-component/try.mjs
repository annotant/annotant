// node try.mjs <url> <selector>… [--json]
// Opens the page in Chromium, runs probe.js on each selector's element, maps
// React 19's positions to the original files with sourcemap.js, and prints one
// line per element (all of it with --json). Playwright is not a dependency of
// the repository: PLAYWRIGHT names the folder of an installed `playwright`.
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT ?? 'playwright',
)
const args = process.argv.slice(2)
const json = args.includes('--json')
const [url, ...selectors] = args.filter((arg) => arg !== '--json')
const script = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')

// sourcemap.js on this side too, reading the disk, as Annotant's server could:
// a Server Component's frames name a chunk on the dev server's disk
// (about://React/Server/file:///…, or rsc://React/Server/… in some versions).
const server = { window: {} }
new Function('window', script('./sourcemap.js'))(server.window)
const SERVER_CHUNK = /^(?:about|rsc):\/\/React\/Server\/(file:\/\/\/[^?]+)/
const fromDisk = (at, chunk) =>
  server.window.__original({ ...at, file: chunk }, (where) =>
    readFile(fileURLToPath(where), 'utf8'),
  )

const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(url, { waitUntil: 'networkidle' })
await page.addScriptTag({ content: script('./probe.js') })
await page.addScriptTag({ content: script('./sourcemap.js') })

for (const selector of selectors) {
  const result = await page.evaluate(
    async ({ selector, chunk }) => {
      const element = document.querySelector(selector)
      if (!element) return undefined
      // A Server Component's chunk is left for this side to map, from the disk.
      const resolve = async (at) =>
        new RegExp(chunk).test(at.file) ? at : window.__original(at)
      return window.__probe(element, resolve)
    },
    { selector, chunk: SERVER_CHUNK.source },
  )
  for (const key of ['writtenAt', 'usedAt', 'project']) {
    const at = result?.[key]
    const chunk = at && SERVER_CHUNK.exec(at.file)
    if (chunk)
      result[key] = {
        ...(await fromDisk(at, chunk[1])),
        component: at.component,
        in: at.in,
        library: at.library,
      }
  }
  console.log(
    json ? `${selector} ${JSON.stringify(result, null, 1)}` : line(selector, result),
  )
}
await browser.close()

/** One element on one line: its component, where its JSX is, where it is used, and the project's place. */
function line(selector, result) {
  if (!result) return `${selector}: not found`
  if (!result.react) return `${selector}: no React fiber`
  const short = (file) =>
    file.replace(/^.*?\/(src|app)\//, '$1/').replace(/^.*\/node_modules\//, '~/')
  const at = (where) =>
    where
      ? `${where.component ?? where.in ?? ''} ${short(where.file)}:${where.line}${where.mapped === false ? ` (served, unmapped: ${where.why})` : ''}${where.library ? ` (via ${where.library})` : ''}`.trim()
      : '-'
  return [
    `${selector} <${result.tag}>`,
    `component ${result.component ?? '-'}`,
    `root of [${result.rootOf.join(', ')}]`,
    `written ${at(result.writtenAt)}`,
    `used ${at(result.usedAt)}`,
    `project ${at(result.project)}`,
    `owners ${result.owners.join(' < ')}`,
    ...(result.serverInfo.length ? [`server ${result.serverInfo.join(', ')}`] : []),
  ].join(' | ')
}
