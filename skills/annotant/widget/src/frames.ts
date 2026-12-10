// Where the page's served positions of React components are in the project,
// as the server maps them (#351): kept for the page's life, asked once each.
import { useEffect, useState } from 'react'
import { type FramePlace, mapFrames } from './api'
import type { Lookup } from './react'

/** The most positions one request asks for, as the server takes them. */
const MAX_FRAMES = 50

/** Each position's place; `undefined` while it is asked. */
const places = new Map<string, FramePlace | undefined>()
const listeners = new Set<() => void>()

/** A library's, the project's, or not known yet (the project's, once the server could not tell). */
export const lookupFrame: Lookup = (frame) => {
  if (!places.has(frame)) return undefined
  const place = places.get(frame)
  if (!place) return undefined
  return place.library ? 'library' : 'project'
}

/** `frame`'s `file:line` in the project, once the server mapped it. */
export const sourceOf = (frame: string | undefined) =>
  frame ? places.get(frame)?.source : undefined

/** Asks the server for the places of `frames` it was not asked for yet; their listeners hear back. */
export function askFrames(frames: (string | undefined)[]) {
  const fresh = [
    ...new Set(frames.filter((frame): frame is string => !!frame && !places.has(frame))),
  ].slice(0, MAX_FRAMES)
  if (!fresh.length) return
  for (const frame of fresh) places.set(frame, undefined)
  void placeAll(fresh)
}

async function placeAll(fresh: string[]) {
  try {
    const { frames: found } = await mapFrames(fresh)
    fresh.forEach((frame, i) => places.set(frame, found[i] ?? {}))
  } catch {
    // An older server, or none: the project's, as without a map.
    for (const frame of fresh) places.set(frame, {})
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
