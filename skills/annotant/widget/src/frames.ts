// Where the page's served positions of React components are in the project,
// as the server maps them (#351): kept for the page's life, asked once each
// (again after a failed request).
import { useEffect, useState } from 'react'
import { type FramePlace, mapFrames } from './api'
import type { Lookup } from './react'

/** The most positions one request asks for, as the server takes them. */
const MAX_FRAMES = 50

/** Each position's place, once the server answered. */
const places = new Map<string, FramePlace>()
/** The positions asked and not answered yet, with the request. */
const asking = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()
/** After a failed request, none before this time: the server may be restarting. */
let quietUntil = 0
/** How long a failed request keeps the next one waiting. */
const RETRY_MS = 10_000

/** A library's, the project's, or not known yet (the project's, once the server could not tell). */
export const lookupFrame: Lookup = (frame) => {
  const place = places.get(frame)
  if (!place) return undefined
  return place.library ? 'library' : 'project'
}

/** `frame`'s `file:line` in the project, once the server mapped it. */
export const sourceOf = (frame: string | undefined) =>
  frame ? places.get(frame)?.source : undefined

/**
 * Asks the server for the places of `frames` it does not know; their
 * listeners hear back. Resolves once all of them are answered, or failed.
 */
export function askFrames(frames: (string | undefined)[]): Promise<void> {
  const wanted = [...new Set(frames.filter((frame): frame is string => !!frame))]
  const fresh = wanted
    .filter((frame) => !places.has(frame) && !asking.has(frame))
    .slice(0, MAX_FRAMES)
  if (fresh.length && Date.now() >= quietUntil) {
    const request = placeAll(fresh)
    for (const frame of fresh) asking.set(frame, request)
  }
  const requests = wanted.flatMap((frame) => {
    const request = asking.get(frame)
    return request ? [request] : []
  })
  return Promise.all(requests).then(() => undefined)
}

async function placeAll(fresh: string[]) {
  try {
    const { frames: found } = await mapFrames(fresh)
    // `null`: the server could not place it; the project's, as without a map.
    fresh.forEach((frame, i) => places.set(frame, found[i] ?? {}))
  } catch (error) {
    // Asked again later: a server restarting, or a slow first build, says nothing of the frames.
    quietUntil = Date.now() + RETRY_MS
    console.warn('annotant: could not place React components’ files', error)
  } finally {
    for (const frame of fresh) asking.delete(frame)
  }
  for (const listener of listeners) listener()
}

/** A number that changes each time the server answers: draw again what `lookupFrame` decided. */
export function useFrames() {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const listener = () => setVersion((value) => value + 1)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])
  return version
}
