// Maps a generated position (a _debugStack frame) to the original file and line,
// through the script's source map: what React 19 needs on a dev server.
;(() => {
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  // Each script's map, or why there is none ({ error }), loaded once per run.
  const maps = new Map()

  /** Reads a URL in the page; try.mjs passes a reader of the disk for a Server Component's chunk. */
  async function fetchText(url) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
    return response.text()
  }

  function mapOf(url, read) {
    if (!maps.has(url))
      maps.set(
        url,
        load(url, read).catch((error) => ({ error: String(error.message ?? error) })),
      )
    return maps.get(url)
  }

  async function load(url, read) {
    const code = await read(url)
    // The last link in the file: others (sourceURL, debugId) may follow it.
    const link = [...code.matchAll(/\/\/[#@] sourceMappingURL=(\S+)/g)].pop()
    if (!link) return { error: 'no sourceMappingURL' }
    const where = new URL(link[1], url)
    const text = where.protocol === 'data:' ? inline(where.href) : await read(where.href)
    // An inline map (data:) has no base of its own: its sources are relative to the script.
    return flatten(JSON.parse(text), where.protocol === 'data:' ? url : where)
  }

  /** An inline map's JSON: base64 (Vite's) or percent-encoded. */
  function inline(href) {
    const comma = href.indexOf(',')
    const data = href.slice(comma + 1)
    return href.slice(0, comma).endsWith(';base64')
      ? new TextDecoder().decode(
          Uint8Array.from(atob(data), (char) => char.charCodeAt(0)),
        )
      : decodeURIComponent(data)
  }

  /** A map's sources and decoded lines; an index map's sections (Turbopack's) merged into one. */
  function flatten(map, base) {
    if (!map.sections)
      return {
        sources: map.sources.map((s) => new URL((map.sourceRoot || '') + s, base).href),
        lines: decode(map.mappings),
      }
    const merged = { sources: [], lines: [] }
    for (const { offset, map: section } of map.sections) {
      const part = flatten(section, base)
      const first = merged.sources.length
      merged.sources.push(...part.sources)
      part.lines.forEach((segments, i) => {
        const line = offset.line + i
        merged.lines[line] = (merged.lines[line] ?? []).concat(
          segments.map(([column, source, ...rest]) => [
            column + (i === 0 ? offset.column : 0),
            source + first,
            ...rest,
          ]),
        )
      })
    }
    return merged
  }

  /** mappings → per generated line, segments [column, source, line, column], all absolute. */
  function decode(mappings) {
    const lines = []
    let source = 0,
      line = 0,
      column = 0
    for (const text of mappings.split(';')) {
      const segments = []
      let generated = 0
      for (const segment of text.split(',')) {
        if (!segment) continue
        const values = []
        let value = 0,
          shift = 0
        for (const char of segment) {
          const digit = B64.indexOf(char)
          value += (digit & 31) << shift
          if (digit & 32) shift += 5
          else {
            values.push(value & 1 ? -(value >>> 1) : value >>> 1)
            value = shift = 0
          }
        }
        generated += values[0]
        if (values.length < 4) continue
        source += values[1]
        line += values[2]
        column += values[3]
        segments.push([generated, source, line, column])
      }
      lines.push(segments)
    }
    return lines
  }

  /**
   * `at` ({ file, line, column }, 1-based, of the served code) in its original
   * file: { ...at, mapped: true, served }, or { ...at, mapped: false, why }.
   */
  window.__original = async (at, read = fetchText) => {
    const map = await mapOf(at.file, read)
    const segments = map.lines?.[at.line - 1] ?? []
    // The last segment that starts at or before the column, none when it is before the first.
    const found = segments.filter((segment) => segment[0] <= at.column - 1).pop()
    if (!found) return { ...at, mapped: false, why: map.error ?? 'no mapping there' }
    return {
      ...at,
      file: map.sources[found[1]],
      line: found[2] + 1,
      column: found[3] + 1,
      mapped: true,
      served: `${at.file}:${at.line}:${at.column}`,
    }
  }
})()
