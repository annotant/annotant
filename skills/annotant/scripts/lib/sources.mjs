// Where a served position of a React component's JSX is in the project
// (#351). The widget reads `url:line:column` from React's fibers on a dev
// server; this maps it to the original file through the script's source map:
// inline (Vite), a `.map` file (esbuild), an index map with `sections`
// (Turbopack), or a Server Component's chunk on disk (Next.js). The position
// comes from the page, so: only the page's own origin is read over HTTP, and
// a map only from there or from the disk; no path outside the project, no
// file larger than MAX_BYTES, no file's content in an error.
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The most positions one request may ask for, as the widget sends them. */
export const MAX_FRAMES = 50
/** The most a frame's text may hold. */
const MAX_FRAME = 2000
/** The most bytes a script or a map may hold: a dev bundle's map is a few MB. */
const MAX_BYTES = 32 * 1024 * 1024
/** How long a read over HTTP may take. */
const FETCH_MS = 5000
/** How long a map is kept: a hover asks for a burst of positions; a rebuild changes it. */
const KEEP_MS = 5000
/** The most maps kept at once. */
const MAX_KEPT = 20
/** The most maps read at once: each may take tens of MB while it is decoded. */
const MAX_READING = 4
/** The most sections an index map may hold. */
const MAX_SECTIONS = 10_000

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * A served position: where the page's code is, 1-based.
 * @typedef {{ url: string, line: number, column: number }} Frame
 */

/**
 * Where a position is: in a library's file, or in the project's at `file`
 * (relative to the project, `/` separated), on `line` when it is known.
 * @typedef {{ library: true } | { file: string, line?: number }} Place
 */

/**
 * A map, decoded: its sources resolved against where it was read, and per
 * generated line its segments `[column, source, line, column]`, 0-based.
 * @typedef {{ sources: (string | null)[], lines: number[][][] }} Decoded
 */

/**
 * `url:line:column`, as the widget sends it; none when it is not one.
 * @param {unknown} text
 * @returns {Frame | undefined}
 */
export function parseFrame(text) {
  if (typeof text !== 'string' || text.length > MAX_FRAME) return undefined
  const match = /^(\S.*):(\d+):(\d+)$/.exec(text)
  if (!match) return undefined
  const [, url = '', line, column] = match
  return { url, line: Number(line), column: Number(column) }
}

/** `file` and its line as a comment writes it: `src/x.tsx:7`, the file alone without one. */
export const sourceText = (/** @type {Place} */ place) =>
  'file' in place ? `${place.file}${place.line ? `:${place.line}` : ''}` : undefined

const isLibrary = (/** @type {string} */ where) =>
  /(^|[/\\])node_modules[/\\]/.test(where)

/**
 * Reads a regular file of at most MAX_BYTES, by its real path, which must be
 * inside `root` (real too): none otherwise, and no reason given.
 * @param {string} file
 * @param {string} root
 */
async function readInside(file, root) {
  let real
  try {
    real = await realpath(file)
  } catch {
    return undefined
  }
  if (!isInside(real, root)) return undefined
  // Not blocking on a pipe, nor following a link swapped in since `realpath`:
  // what is opened is checked to be a regular file before it is read.
  const flags = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW
  const handle = await open(real, flags).catch(() => undefined)
  if (!handle) return undefined
  try {
    const stats = await handle.stat()
    if (!stats.isFile() || stats.size > MAX_BYTES) return undefined
    return { text: await handle.readFile('utf8'), path: real }
  } catch {
    return undefined
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/** @param {string} file @param {string} root */
const isInside = (file, root) => file === root || file.startsWith(root + path.sep)

/**
 * Reads `url` over HTTP, of at most MAX_BYTES, following no redirect; tells
 * `warn` why not, never with what it read.
 * @param {URL} url
 * @param {(why: string) => void} warn
 * @returns {Promise<string | undefined>}
 */
async function fetchText(url, warn) {
  const where = `${url.origin}${url.pathname}`
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_MS),
    })
    if (!response.ok || !response.body) {
      warn(`could not read ${where} (HTTP ${response.status})`)
      return undefined
    }
    const tooLarge = () => {
      warn(`could not read ${where} (larger than ${MAX_BYTES} bytes)`)
      return undefined
    }
    if (Number(response.headers.get('content-length')) > MAX_BYTES) return tooLarge()
    const decoder = new TextDecoder()
    let text = ''
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > MAX_BYTES) return tooLarge()
      text += decoder.decode(chunk, { stream: true })
    }
    return text + decoder.decode()
  } catch (error) {
    warn(`could not read ${where} (${reasonOf(error)})`)
    return undefined
  }
}

/**
 * An error's kind, never its message (which may quote what was read): a
 * system code (ECONNREFUSED, a certificate's), else its name.
 * @param {unknown} error
 */
function reasonOf(error) {
  const cause = error instanceof Error ? error.cause : undefined
  for (const value of [cause, error]) {
    const code =
      value && typeof value === 'object' && 'code' in value ? value.code : undefined
    if (typeof code === 'string' && code) return code
  }
  return error instanceof Error ? error.name : 'error'
}

/** An inline map's JSON: base64 or percent-encoded. @param {string} href */
function inlineMap(href) {
  const comma = href.indexOf(',')
  if (comma === -1) return undefined
  const data = href.slice(comma + 1)
  try {
    return href.slice(0, comma).endsWith(';base64')
      ? Buffer.from(data, 'base64').toString('utf8')
      : decodeURIComponent(data)
  } catch {
    return undefined
  }
}

/**
 * The map JSON as an object, or none: a parse error would carry the file's
 * first bytes, so it is not kept.
 * @param {string | undefined} text
 */
function parseMap(text) {
  if (!text) return undefined
  try {
    const map = JSON.parse(text)
    return map && typeof map === 'object' ? map : undefined
  } catch {
    return undefined
  }
}

/** mappings → per generated line, segments [column, source, line, column], all absolute. @param {string} mappings */
function decode(mappings) {
  /** @type {number[][][]} */
  const lines = []
  let source = 0
  let line = 0
  let column = 0
  for (const text of mappings.split(';')) {
    /** @type {number[][]} */
    const segments = []
    let generated = 0
    for (const segment of text.split(',')) {
      if (!segment) continue
      /** @type {number[]} */
      const values = []
      let value = 0
      let shift = 0
      for (const char of segment) {
        const digit = B64.indexOf(char)
        if (digit === -1) return lines
        value += (digit & 31) * 2 ** shift
        if (digit & 32) shift += 5
        else {
          values.push(value % 2 ? -Math.floor(value / 2) : Math.floor(value / 2))
          value = 0
          shift = 0
        }
      }
      generated += values[0] ?? 0
      if (values.length < 4) continue
      source += values[1] ?? 0
      line += values[2] ?? 0
      column += values[3] ?? 0
      segments.push([generated, source, line, column])
    }
    lines.push(segments)
  }
  return lines
}

/**
 * A map's sources and decoded lines; an index map's sections (Turbopack's)
 * merged into one, MAX_SECTIONS at most, none of them an index map itself. A
 * section given by `url` is left out: it would be read from where a file
 * names.
 * @param {any} map
 * @param {URL} base Where the map was read, for its relative sources.
 * @param {boolean} [inSection] Whether `map` is a section's.
 * @returns {Decoded}
 */
function flatten(map, base, inSection = false) {
  if (Array.isArray(map.sections) && inSection) return { sources: [], lines: [] }
  if (!Array.isArray(map.sections)) {
    const root = typeof map.sourceRoot === 'string' ? map.sourceRoot : ''
    const sources = Array.isArray(map.sources) ? map.sources : []
    return {
      sources: sources.map((/** @type {unknown} */ source) =>
        typeof source === 'string' ? resolveSource(root + source, base) : null,
      ),
      lines: typeof map.mappings === 'string' ? decode(map.mappings) : [],
    }
  }
  /** @type {Decoded} */
  const merged = { sources: [], lines: [] }
  for (const section of map.sections.slice(0, MAX_SECTIONS)) {
    if (!section?.map || typeof section.map !== 'object') continue
    const offsetLine = Number(section.offset?.line) || 0
    const offsetColumn = Number(section.offset?.column) || 0
    const part = flatten(section.map, base, true)
    const first = merged.sources.length
    merged.sources.push(...part.sources)
    part.lines.forEach((segments, i) => {
      // Added to the line in place: copying it for each section is quadratic.
      const line = (merged.lines[offsetLine + i] ??= [])
      for (const [column = 0, source = 0, ...rest] of segments) {
        line.push([column + (i === 0 ? offsetColumn : 0), source + first, ...rest])
      }
    })
  }
  return merged
}

/**
 * A map's source as an absolute URL, or a project-relative path for the
 * bundlers' own schemes: Turbopack's `turbopack:///[project]/…`, webpack's
 * `webpack://<name>/./…`.
 * @param {string} source
 * @param {URL} base
 */
function resolveSource(source, base) {
  const turbopack = /^turbopack:\/\/\/\[project\]\/(.*)$/.exec(source)
  if (turbopack) return `project:${turbopack[1]}`
  const webpack = /^webpack:\/\/[^/]*\/(\.\/.*)$/.exec(source)
  if (webpack) return `project:${webpack[1]}`
  try {
    return new URL(source, base).href
  } catch {
    return null
  }
}

/**
 * Maps frames to the project's files. `projectRoot` is the project's folder:
 * no file is read, nor named, outside it (its build folder, `.next/`, is in
 * it). `warn` hears why a map could not be read, never what it holds.
 * @param {string} projectRoot
 * @param {(why: string) => void} [warn]
 */
export function createSources(projectRoot, warn = () => {}) {
  /** @type {Promise<string>} */
  let rootPromise
  const realRoot = () =>
    (rootPromise ??= realpath(projectRoot).catch(() => path.resolve(projectRoot)))
  /** Each script's map, by its URL, with when it was read. @type {Map<string, { at: number, map: Promise<Decoded | undefined> }>} */
  const kept = new Map()
  // The reads under way, and those waiting for one to end.
  let reading = 0
  /** @type {(() => void)[]} */
  const waiting = []

  /**
   * The map of a script on disk (a Server Component's chunk): inline, or a
   * file next to it, never a URL.
   * @param {string} file
   */
  async function diskMap(file) {
    const root = await realRoot()
    const script = await readInside(file, root)
    const link = script && lastMapLink(script.text)
    if (!script || !link) return undefined
    const base = pathToFileURL(script.path)
    if (link.startsWith('data:')) return mapFrom(inlineMap(link), base)
    let where
    try {
      where = new URL(link, base)
    } catch {
      return undefined
    }
    if (where.protocol !== 'file:') return undefined
    const mapFile = filePath(where)
    const map = mapFile ? await readInside(mapFile, root) : undefined
    return map && mapFrom(map.text, pathToFileURL(map.path))
  }

  /**
   * A script's map, read once per KEEP_MS.
   * @param {string} key
   * @param {() => Promise<Decoded | undefined>} read
   */
  function mapOf(key, read) {
    const now = Date.now()
    const entry = kept.get(key)
    if (entry && now - entry.at < KEEP_MS) return entry.map
    for (const [old, { at }] of kept) if (now - at >= KEEP_MS) kept.delete(old)
    while (kept.size >= MAX_KEPT) {
      const [oldest] = kept.keys()
      if (oldest === undefined) break
      kept.delete(oldest)
    }
    const map = limited(read).catch((error) => {
      // A map that breaks the decoder, or a disk that fails: a bug to see.
      warn(`could not read the map of ${key.replace(/[?#].*$/, '')} (${reasonOf(error)})`)
      return undefined
    })
    kept.set(key, { at: now, map })
    return map
  }

  /**
   * Runs `read` once fewer than MAX_READING others run.
   * @template T
   * @param {() => Promise<T>} read
   */
  async function limited(read) {
    if (reading >= MAX_READING)
      await new Promise((resolve) => waiting.push(() => resolve(undefined)))
    reading++
    try {
      return await read()
    } finally {
      reading--
      waiting.shift()?.()
    }
  }

  /**
   * A source of a map (an absolute URL, or `project:` a project-relative
   * path) as a file of the project, by its real path; none outside it.
   * @param {string} source
   * @returns {Promise<{ library: true } | { file: string } | undefined>}
   */
  async function fileOf(source) {
    if (isLibrary(source)) return { library: true }
    const root = await realRoot()
    /** @type {string[]} */
    const candidates = []
    if (source.startsWith('project:')) candidates.push(path.join(root, source.slice(8)))
    else {
      let url
      try {
        url = new URL(source)
      } catch {
        return undefined
      }
      if (url.protocol === 'file:') {
        const file = filePath(url)
        if (file) candidates.push(file)
      } else if (url.protocol === 'http:' || url.protocol === 'https:') {
        let pathname
        try {
          pathname = decodeURIComponent(url.pathname)
        } catch {
          return undefined
        }
        // Vite serves a file outside its root under /@fs/; else the path is the project's.
        pathname = pathname.replace(/^\/@fs\//, '/')
        candidates.push(pathname, path.join(root, pathname))
      }
    }
    for (const candidate of candidates) {
      if (!path.isAbsolute(candidate)) continue
      const real = await realpath(candidate).catch(() => undefined)
      if (!real || !isInside(real, root) || real === root || isLibrary(real)) continue
      return { file: path.relative(root, real).split(path.sep).join('/') }
    }
    return undefined
  }

  /**
   * Where `frame` is, the page being `origin`: a library's, the project's
   * file and line, or none (no page asking, no map, a position no map
   * covers, a file outside the project). Never throws: a position comes from
   * the page, and the comment it goes with is saved anyway.
   * @param {Frame} frame
   * @param {string | undefined} origin The page's origin, the request's.
   * @returns {Promise<Place | undefined>}
   */
  async function place(frame, origin) {
    // Only for the page it serves: a request with no page says nothing of the project's files.
    if (!origin) return undefined
    try {
      return await placeFrom(frame, origin)
    } catch (error) {
      warn(`could not place a position (${reasonOf(error)})`)
      return undefined
    }
  }

  /**
   * @param {Frame} frame
   * @param {string} origin
   * @returns {Promise<Place | undefined>}
   */
  async function placeFrom(frame, origin) {
    const { url, line, column } = frame
    if (isLibrary(url)) return { library: true }
    // React 18's _debugSource: the original file, already.
    if (path.isAbsolute(url)) {
      const found = await fileOf(pathToFileURL(url).href)
      return found && 'file' in found ? { ...found, line } : found
    }
    // Next.js on webpack: the file is right, its line the compiled module's.
    const webpack = /^webpack-internal:\/\/\/(?:\([^)]*\)\/)?(\.\/.*)$/.exec(url)
    if (webpack) return fileOf(`project:${webpack[1]}`)

    let decoded
    // A Server Component's chunk, on disk: React gives it as about://React/Server/file:///…?<n>.
    const server = /^about:\/\/React\/Server\/(file:\/\/\/.*)$/.exec(url)
    let parsed
    try {
      parsed = new URL(server ? server[1] : url)
    } catch {
      return undefined
    }
    if (parsed.protocol === 'file:') {
      parsed.search = ''
      const file = filePath(parsed)
      if (!file) return undefined
      decoded = await mapOf(parsed.href, () => diskMap(file))
    } else if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      // What that page's own scripts are, and no other origin's.
      if (parsed.origin !== origin) return undefined
      decoded = await mapOf(parsed.href, () => httpMap(parsed, warn))
    } else return undefined

    const segments = decoded?.lines[line - 1] ?? []
    // The last segment that starts at or before the column.
    const found = segments.findLast((segment) => (segment[0] ?? 0) <= column - 1)
    const source = found && decoded?.sources[found[1] ?? -1]
    if (!found || !source) return undefined
    const file = await fileOf(source)
    return file && 'file' in file ? { ...file, line: (found[2] ?? 0) + 1 } : file
  }

  return { place }
}

/**
 * A `file:` URL's path; none for one Node cannot take (a host, an encoded
 * separator).
 * @param {URL} url
 */
function filePath(url) {
  try {
    return fileURLToPath(url)
  } catch {
    return undefined
  }
}

/**
 * The map of a script read over HTTP from the page's origin: inline, or at
 * a URL of that origin.
 * @param {URL} url
 * @param {(why: string) => void} warn
 */
async function httpMap(url, warn) {
  const code = await fetchText(url, warn)
  const link = code && lastMapLink(code)
  if (!link) return undefined
  if (link.startsWith('data:')) return mapFrom(inlineMap(link), url)
  let where
  try {
    where = new URL(link, url)
  } catch {
    return undefined
  }
  // Never another origin than the page's: a file may name any URL.
  if (where.origin !== url.origin) return undefined
  return mapFrom(await fetchText(where, warn), where)
}

/** The last `sourceMappingURL` in a script: others (sourceURL, debugId) may follow it. @param {string} code */
function lastMapLink(code) {
  const links = [...code.matchAll(/\/\/[#@] sourceMappingURL=(\S+)/g)]
  return links.at(-1)?.[1]
}

/**
 * @param {string | undefined} text
 * @param {URL} base
 */
function mapFrom(text, base) {
  const map = parseMap(text)
  return map ? flatten(map, base) : undefined
}
