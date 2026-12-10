import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type SyntheticEvent,
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import {
  anchorFromArea,
  anchorFromDrawing,
  anchorFromElement,
  areaReady,
  type DrawnPoint,
  elementFromAnchor,
  quoteFromSelection,
  rangeFromAnchor,
  scrollToArea,
  startRect,
} from './anchors'
import { drawingImage } from './drawing'
import {
  createComment,
  deleteComment,
  fetchDiff,
  type FileDiff,
  imageUrl,
  updateComment,
  useAllComments,
  useComments,
  type GitNow,
  useGitPlace,
  useRoute,
  useNewerRelease,
  useServerSettings,
} from './api'
import {
  APP_ROUTE,
  type GitPlace,
  type NewImage,
  type ReviewAnchor,
  type ReviewArea,
  type ReviewBox,
  type ReviewComment,
  type ReviewMessage,
  type ReviewNode,
  type ReviewPickedArea,
  type ReviewComponent,
  type ReviewPickedElement,
  type ReviewProgress,
  type Status,
  answered,
  byPanelOrder,
  gaveUp,
  gist,
  isActive,
  isAsking,
  isPending,
  isReply,
  lastWrite,
  latestAttached,
  latestText,
  modelOf,
  openingOf,
  paused,
  placeName,
  statusOf,
  threadOrder,
  writtenOn,
} from './domain'
import { fits } from './images'
import { DebugPanel, DebugToggle } from './debug'
import { readLocal, readSession, writeLocal, writeSession } from './session'
import {
  type Box,
  type Side,
  type Size,
  fitBox,
  fitPlace,
  mirrorPlace,
  placeOf,
  placeStyle,
  readLayout,
  viewport,
  writeLayout,
} from './layout'
import { setInlineStyle } from './inline'
import { askFrames, lookupFrame, sourceOf, useFrames } from './frames'
import { type HeldComponent, componentOf } from './react'
import { clearHighlights, paintHighlights, scrollToComment } from './highlights'
import {
  AreaDrawer,
  AreaMarks,
  AreaOutline,
  ElementMarks,
  ElementPicker,
  QuoteBubbles,
  SketchDrawer,
  TargetOutline,
} from './overlays'
import {
  Boundary,
  Button,
  type Caret,
  Checkbox,
  Chip,
  Composer,
  DateTime,
  type IconName,
  Icon,
  IconButton,
  MenuButton,
  Spinner,
  Textarea,
  Toasts,
  Toggle,
  ToolButton,
  toast,
} from './components'
import { activityOf, isOngoing, stepKey } from './activity'
import {
  SHORTCUT_LIST,
  SHORTCUTS,
  type KeyboardLayout,
  type Shortcut,
  ariaShortcut,
  fieldOf,
  readKeyboard,
  shortcutLabel,
  shortcutOf,
} from './shortcuts'
import {
  NEEDS_YOU_REACH,
  PANEL_IN_MS,
  PANEL_OUT_MS,
  REDUCED_MOTION,
  scrollBehavior,
} from './styles'
import { useDark } from './theme'
import { Linked, type Repository } from './links'
import { Markdown } from './markdown'
import { appHref, appUrl, pageUrl } from './pages'
import { editorLink, locate, type Editor } from './editor'
import { FileDiffView, countsOf, useDiffs, type LineCounts } from './diff'
import { SettingsDialog } from './settings'
import ant from './assets/ant.webp'
import antThinking from './assets/ant-thinking.webp'

const REPOSITORY = 'https://github.com/annotant/annotant'

const PANEL_WIDTH = 380
const MIN_PANEL_WIDTH = 320
const MAX_PANEL_RATIO = 0.8

// How close to its end, in pixels, a conversation counts as read to the end.
const NEAR_END = 40
// How long a smooth scroll to the end may take: the button stays away meanwhile.
const GLIDE_MS = 800

const clampWidth = (value: number) =>
  Math.round(
    Math.min(Math.max(value, MIN_PANEL_WIDTH), window.innerWidth * MAX_PANEL_RATIO),
  )
const PENDING_CENTER_MS = 5000
const FLASH_MS = 1500
// The release whose dot the reader saw, kept for every tab of the app.
const RELEASE_SEEN_KEY = 'annotant:release-seen'
// How a release reaches this session (README, Updating).
const UPDATE_COMMAND = 'claude plugin marketplace update annotant'
const UI_KEY = 'annotant:ui'
const CENTER_KEY = 'annotant:center'
// What the reader had in progress when the page reloaded (the app's dev server
// does, on an agent's edit): the comment being written, and the tool in use.
const DRAFT_KEY = 'annotant:draft'
// Its images and its drawing's picture, apart: written as they change, not on each key typed.
const PICTURES_KEY = 'annotant:draft-pictures'
// The replies being written, one per thread (by its id), with their pictures
// while the tab has room; and, per stopped thread, its comment being edited to
// send it again.
const REPLIES_KEY = 'annotant:replies'
const RESEND_KEY = 'annotant:resend'
const TOOL_KEY = 'annotant:tool'
// The message box that had the focus, and its caret: back with them after a reload.
const FOCUS_KEY = 'annotant:focus'

/** Where the shortcuts moving through the page's comments go, in the panel's order. */
const STEPS = { next: 1, previous: -1 } as const satisfies Partial<
  Record<Shortcut, number>
>

type View = 'page' | 'all'
type StatusFilter = 'all' | 'open' | 'asking' | 'resolved'

const STATUS_CHIPS: Record<Status, string> = {
  open: 'Open',
  claimed: 'In progress',
  asking: 'Needs you',
  answered: 'Answered',
  stopped: 'Stopped',
  resolved: 'Resolved',
}

const STEP_ICONS: Record<string, IconName> = {
  read: 'file-text',
  edit: 'pencil',
  write: 'file-plus',
  delete: 'file-minus',
  multiedit: 'pencil',
  bash: 'terminal',
  search: 'search',
  mcp: 'plug',
  web: 'globe',
  skill: 'lightning',
  start: 'lightning',
  thinking: 'bulb',
  message: 'chat',
}

const SLIDE_MS = 250
/**
 * How long after the hooks were sent a comment an agent may take to claim it
 * before the widget says it waits for a free agent: three run at a time, and a
 * start alone often takes ten seconds.
 */
const BUSY_AFTER_MS = 15_000
/**
 * How long before the widget says no agent has started: the session watching
 * may refuse agents (background tasks turned off), or have three long ones.
 */
const NO_AGENT_AFTER_MS = 60_000
/** How often the cards' relative dates (_5 min ago_) move on. */
const DATES_EVERY_MS = 60_000

function StepLine({
  step,
  className,
}: {
  step: ReviewProgress | undefined
  className: string
}) {
  const failed = !isOngoing(step)
  return (
    <div
      className={`${className}${failed ? ' an-current-line--failed' : ''}`}
      title={step?.error}
      aria-hidden="true"
    >
      <span className="an-step-icon">
        <Icon name={step ? (STEP_ICONS[step.kind] ?? 'wrench') : 'lightning'} />
      </span>
      {/* The dots inside the text: cut with it, they leave one ellipsis, not two. */}
      <span className="an-current-text">
        {activityOf(step)}
        {!failed && (
          <span className="an-dots" aria-hidden="true">
            <i>.</i>
            <i>.</i>
            <i>.</i>
          </span>
        )}
      </span>
    </div>
  )
}

/**
 * The sign that an agent is at work, in the strip right above the message
 * box: a moving sheen and the latest step only, never the list. A new step
 * pushes the previous one out to the right and comes in from the left. Screen
 * readers are told by `atWorkStatus`, not step by step: the lines here are
 * hidden from them.
 */
function CurrentStep({ step }: { step: ReviewProgress | undefined }) {
  const key = stepKey(step)
  const previous = useRef(step)
  const [leaving, setLeaving] = useState<ReviewProgress>()

  // A layout effect, so the incoming line never paints once in place before
  // it starts sliding.
  useLayoutEffect(() => {
    const before = previous.current
    if (stepKey(before) === key) return undefined
    setLeaving(before)
    const timer = setTimeout(() => setLeaving(undefined), SLIDE_MS)
    return () => clearTimeout(timer)
  }, [key])
  // After the one above, so it compares against the previous render's step.
  useLayoutEffect(() => {
    previous.current = step
  })

  return (
    <div className="an-current" data-testid="an-progress">
      {leaving && (
        <StepLine
          key={`out-${stepKey(leaving)}`}
          step={leaving}
          className="an-current-line an-current-line--out"
        />
      )}
      <StepLine
        key={key}
        step={step}
        className={`an-current-line${leaving ? ' an-current-line--in' : ''}`}
      />
    </div>
  )
}

/**
 * What screen readers hear of a run at work: that it works, said again only
 * after a step that failed, which is read with its error when it has one (the
 * line keeps it in its title).
 */
function atWorkStatus(step: ReviewProgress | undefined) {
  if (isOngoing(step)) return 'Claude is working on it'
  return step?.error ? `${activityOf(step)}: ${step.error}` : activityOf(step)
}

/** What an open comment says, by how long ago the hooks were sent it. */
const WAITS = [
  { after: 0, text: 'Claude has your comment, an agent is starting…' },
  {
    after: BUSY_AFTER_MS,
    text: 'Claude has your comment, waiting for a free agent…',
    title:
      'Annotant runs three agents at a time; one starts on your comment as soon as another ends.',
  },
  {
    after: NO_AGENT_AFTER_MS,
    text: 'No agent has started. Check the Claude Code session watching.',
    title:
      'The server handed your comment over a minute ago and no agent claimed it: the session running /annotant says why, or run it again.',
  },
]

/** The same, for the reader's reply in the thread. */
const REPLY_WAITS = [
  { after: 0, text: 'Claude has your reply, an agent is picking it up…' },
  {
    after: BUSY_AFTER_MS,
    text: 'Claude has your reply, waiting for a free agent…',
    title:
      'Annotant runs three agents at a time; one picks up your reply as soon as another ends.',
  },
  {
    after: NO_AGENT_AFTER_MS,
    text: 'No agent has picked up your reply. Check the Claude Code session watching.',
    title:
      'The server handed your reply over a minute ago and no agent claimed it: the session running /annotant says why, or run it again.',
  },
]

/**
 * An open comment while a session watches, in the strip above the message
 * box: sent, then handed over to the
 * hooks, then, while no agent claims it, waiting for one, then not started.
 * Each return to `open` starts again, with its message's `notifiedAt`; `reply` when
 * it is the reader's reply.
 */
function Waiting({
  notifiedAt,
  reply,
}: {
  notifiedAt: string | undefined
  reply: boolean
}) {
  const waits = reply ? REPLY_WAITS : WAITS
  const since = notifiedAt ? Date.parse(notifiedAt) : undefined
  const [now, setNow] = useState(Date.now)
  const wait =
    since === undefined ? undefined : waits.findLast(({ after }) => now >= since + after)
  const next =
    since === undefined ? undefined : waits.find(({ after }) => now < since + after)
  const due = next && since !== undefined ? since + next.after : undefined

  useEffect(() => {
    if (due === undefined) return undefined
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, due - Date.now()))
    return () => clearTimeout(timer)
  }, [due])

  return (
    <div className="an-working" data-testid="an-working" title={wait?.title}>
      <Spinner />
      <span>{wait?.text ?? 'Sent…'}</span>
    </div>
  )
}

/** How far the pointer moves, in pixels, before a press is a drag. */
const DRAG = 4

/**
 * A message in the thread. Its date, under every message, would be noise: a
 * click on the message, or Enter or Space on it, shows or hides it, and screen
 * readers read it all along. The date as well as the time: a
 * thread can outlive the day it started.
 */
function Message({
  author,
  at,
  dated,
  pending = false,
  onToggle,
  children,
}: {
  author: ReviewMessage['author']
  at: string
  dated: boolean
  /** No agent got it yet: faded until one does. */
  pending?: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const pressedAt = useRef<{ x: number; y: number }>(undefined)
  return (
    <div
      className={`an-msg an-msg--${author}${pending ? ' an-msg--pending' : ''}`}
      data-pending={pending || undefined}
      tabIndex={0}
      data-testid="an-msg"
      onMouseDown={(event) => {
        pressedAt.current = { x: event.clientX, y: event.clientY }
      }}
      onClick={(event) => {
        // A link, a button or a field keeps its own action; an image is in a link.
        const { target } = event
        if (
          target instanceof Element &&
          target.closest('a, button, input, textarea, select, label')
        )
          return
        // A drag that selects the text is not a click: the widget's shadow root
        // may hide its selection from the document's, so the pointer tells too.
        const from = pressedAt.current
        if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG)
          return
        if (getSelection()?.toString()) return
        onToggle()
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || event.repeat) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onToggle()
      }}
    >
      {children}
      <DateTime className={dated ? 'an-message-time' : 'an-visually-hidden'} at={at} />
    </div>
  )
}

/** No file: `added` and `deleted` when the message has none. */
const NONE: string[] = []

/** What the run did to a file: its icon and the word that says it (its colour: `an-changed--*`). */
const CHANGES = {
  added: { icon: 'file-plus', label: 'Added' },
  modified: { icon: 'file-text', label: 'Modified' },
  deleted: { icon: 'file-minus', label: 'Deleted' },
} as const

/**
 * The files the run behind Claude's message changed, under it, or the run at
 * work has changed so far, at the thread's end: by name when
 * it changed one, else folded into a count that opens on a click. Once the
 * list shows, each file's diff loads, for the lines it added and removed on
 * its row; a click on the row unfolds the diff. Each file's path copies, and
 * each but a deleted one opens in the project's editor, once the server said
 * where the project is and unless `editor` is `false`; one out of the project
 * is marked external.
 */
function ChangedFiles({
  files,
  added = NONE,
  deleted = NONE,
  firstLines,
  diffOf,
  editor,
  editorIgnored,
  root,
  version,
}: {
  files: string[]
  added?: string[] | undefined
  deleted?: string[] | undefined
  /** The first line the run changed in each file: where the editor opens it. */
  firstLines?: Record<string, number> | undefined
  /** The run's diff of a file; none without a run to ask for it. */
  diffOf?: ((file: string) => Promise<FileDiff>) | undefined
  editor: Editor | undefined
  editorIgnored?: true | undefined
  root: string | undefined
  /** A run at work: changes when it writes again, and its diffs load again. */
  version?: string | undefined
}) {
  const [open, setOpen] = useState(false)
  const folds = files.length > 1
  // Loaded once the list shows, for the counts on each file's row.
  const { diffs, retry } = useDiffs(files, diffOf, !folds || open, version)
  // The files whose diff is open.
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())
  const toggleDiff = (file: string) => {
    const next = new Set(shown)
    // Opening a diff that failed asks for it again.
    if (!next.delete(file)) {
      next.add(file)
      retry(file)
    }
    setShown(next)
  }
  // The file whose path was just copied, or could not be, for a moment.
  const [copied, setCopied] = useState<{ file: string; error?: string }>()
  const copyPath = async (file: string) => {
    let error: string | undefined
    try {
      // Undefined out of a secure context (http on a LAN address, `*.test`…).
      if (!(navigator.clipboard as Clipboard | undefined))
        throw new Error('the browser allows it only on https or localhost')
      await navigator.clipboard.writeText(file)
    } catch (failure) {
      console.warn('annotant: the path could not be copied', failure)
      error = failure instanceof Error ? failure.message : String(failure)
    }
    setCopied({ file, ...(error === undefined ? {} : { error }) })
    setTimeout(
      () => setCopied((current) => (current?.file === file ? undefined : current)),
      error === undefined ? 1500 : 4000,
    )
  }
  const count = `${files.length} ${files.length === 1 ? 'file' : 'files'} changed`
  return (
    <div className="an-changed" data-testid="an-changed">
      {folds && (
        <button
          type="button"
          className="an-changed-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="chevron-down" />
          {count}
        </button>
      )}
      {(!folds || open) && (
        <ul aria-label={folds ? undefined : count}>
          {files.map((file) => {
            const { name, path, external } = locate(root, file)
            const status = deleted.includes(file)
              ? 'deleted'
              : added.includes(file)
                ? 'added'
                : 'modified'
            const change = CHANGES[status]
            const counts = countsOf(diffs[file])
            return (
              <li
                key={file}
                className={`an-changed--${status}${shown.has(file) ? ' an-file--open' : ''}`}
              >
                <div className="an-file-head">
                  <span
                    className="an-change"
                    role="img"
                    aria-label={change.label}
                    title={change.label}
                  >
                    <Icon name={change.icon} />
                  </span>
                  {/* The name, and through its ::after the whole row, unfolds the run's
                      diff; a deleted folder has no lines. */}
                  {diffOf && !file.endsWith('/') ? (
                    <button
                      type="button"
                      className="an-file-name"
                      // The visible path, whole: its folders are a span of their own.
                      aria-label={name}
                      aria-expanded={shown.has(file)}
                      title={shown.has(file) ? 'Hide the diff' : 'Show the diff'}
                      onClick={() => toggleDiff(file)}
                    >
                      <Icon name="chevron-down" />
                      <FilePath name={name} />
                    </button>
                  ) : (
                    <FilePath name={name} />
                  )}
                  {external && (
                    // Out of the project: the badge tells where, on hover.
                    <span className="an-external" title={path ?? file}>
                      external
                    </span>
                  )}
                  <span className="an-file-fill" />
                  {counts && <LineCountsView counts={counts} />}
                  <CopyPath
                    name={name}
                    copied={copied?.file === file ? copied : undefined}
                    onCopy={() => void copyPath(file)}
                  />
                  {/* A deleted file has nothing left to open. */}
                  {editor && path && status !== 'deleted' ? (
                    <a
                      className="an-file-action"
                      href={editorLink(editor, path, firstLines?.[file])}
                      aria-label={`Open ${name} in ${editor.name}`}
                      title={
                        editor.assumed
                          ? `Open in ${editor.name} (another editor: "editor" in .annotant.json)`
                          : `Open in ${editor.name}`
                      }
                    >
                      <Icon name="external" />
                      Open
                    </a>
                  ) : (
                    editorIgnored &&
                    status !== 'deleted' && (
                      <span
                        className="an-file-action an-file-action--off"
                        title={
                          '"editor" in .annotant.json names no editor Annotant can open'
                        }
                      >
                        <Icon name="external" />
                        Open
                      </span>
                    )
                  )}
                </div>
                {diffOf && shown.has(file) && (
                  <FileDiffView file={file} loaded={diffs[file]} />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Copies a file's path: ticked once copied, a cross with the reason when not. */
function CopyPath({
  name,
  copied,
  onCopy,
}: {
  name: string
  /** The last copy of this path, for a moment: failed when it has an error. */
  copied: { error?: string } | undefined
  onCopy: () => void
}) {
  const failed = copied?.error !== undefined
  return (
    <button
      type="button"
      className={`an-file-action${failed ? ' an-file-action--failed' : ''}`}
      aria-label={`Copy the path of ${name}`}
      title={
        !copied ? 'Copy the path' : failed ? `Could not copy: ${copied.error}` : 'Copied'
      }
      onClick={onCopy}
    >
      <Icon name={!copied ? 'copy' : failed ? 'x' : 'check'} />
    </button>
  )
}

/** A file's path, its folders dimmed so its name stands out. */
function FilePath({ name }: { name: string }) {
  const cut = name.lastIndexOf('/') + 1
  return (
    <code className="an-file-path">
      {cut > 0 && <span className="an-file-dir">{name.slice(0, cut)}</span>}
      {name.slice(cut)}
    </code>
  )
}

/** The lines a run added to a file (green) and removed from it (red), when any. */
function LineCountsView({ counts }: { counts: LineCounts }) {
  return (
    <span
      className="an-file-counts"
      aria-label={`${counts.added} added, ${counts.removed} removed`}
    >
      {counts.added > 0 && <span className="an-file-added">+{counts.added}</span>}
      {counts.removed > 0 && <span className="an-file-removed">−{counts.removed}</span>}
    </span>
  )
}

/**
 * Claude's question, with the answers it offers. While it waits on the reader,
 * an option answers it at once, or, when several may be picked, ticks it for
 * the Send button; afterwards, the options the reader chose stay marked.
 */
function Question({
  message,
  repository,
  live,
  chosen,
  picked,
  busy,
  onToggle,
  onAnswer,
}: {
  message: ReviewMessage
  /** Where the issues the question cites are. */
  repository: Repository | undefined
  /** The thread waits on the reader's answer to this question. */
  live: boolean
  /** What the reader answered, once they did. */
  chosen: string[]
  picked: string[]
  busy: boolean
  onToggle: (label: string) => void
  /** `withText`: the reader's typed text goes with the choices. */
  onAnswer: (choices: string[], withText: boolean) => void
}) {
  const multiple = !!message.multiple
  return (
    <div className="an-ask">
      <span className="an-ask-label">Question</span>
      <Markdown text={message.body} repository={repository} />
      {!!message.options?.length && (
        <div
          className="an-options"
          role="group"
          aria-label={multiple ? 'Pick one or more answers' : 'Pick an answer'}
          data-testid="an-options"
        >
          {message.options.map((option) => {
            const on = live
              ? picked.includes(option.label)
              : chosen.includes(option.label)
            return (
              <button
                key={option.label}
                type="button"
                className={`an-option${on ? ' an-option--on' : ''}`}
                {...(multiple ? { role: 'checkbox', 'aria-checked': on } : {})}
                disabled={!live || busy}
                onClick={() => {
                  if (multiple) onToggle(option.label)
                  else onAnswer([option.label], false)
                }}
              >
                {multiple && (
                  <span className="an-option-box">{on && <Icon name="check" />}</span>
                )}
                <span className="an-option-text">
                  <strong>{option.label}</strong>
                  {option.description && <span>{option.description}</span>}
                </span>
                {!multiple && !live && on && <Icon name="check" />}
              </button>
            )
          })}
        </div>
      )}
      {live && multiple && (
        <div className="an-actions">
          <Button
            small
            icon="send"
            disabled={busy || !picked.length}
            onClick={() => onAnswer(picked, true)}
          >
            Send
          </Button>
        </div>
      )}
    </div>
  )
}

/** Said when the images leave a drawing's picture no room: Claude gets its lines alone. */
const PICTURE_LEFT_OUT =
  "The drawing's picture was left out: the message's images take all the room."

/** The images attached so far, with those just pasted, dropped or chosen. */
const adding = (images: NewImage[] = [], added: NewImage[]) => [...images, ...added]

/** The images attached so far, but the one at `index`. */
const removing = <T,>(list: T[] = [], index: number) =>
  list.filter((_, other) => other !== index)

/** What the reader wrote or attached in a draft: Escape or a click away would lose it. */
const written = (draft: Pick<Draft, 'body' | 'images' | 'elements'>) =>
  !!draft.body.trim() || !!draft.images?.length || !!draft.elements?.length

/**
 * A draft about the page, with neither the text, the element, the area nor
 * the drawing it was about: one target per message, the next one takes its
 * place.
 */
function untargeted(draft: Draft): Draft {
  const {
    area: _,
    sketch: __,
    elements: ___,
    element: ____,
    prefix: _____,
    suffix: ______,
    occurrences: _______,
    ...rest
  } = draft
  return { ...rest, ...PAGE_LEVEL }
}

/** The reply being written, as the reader left it in its message box. */
interface FollowUp {
  id: string
  body: string
  images?: NewImage[]
  /** Its target, an element or else an area: one at most. */
  elements?: ReviewPickedElement[]
  area?: ReviewPickedArea
  /** With an area drawn freehand: its picture, sent with the images for Claude. */
  sketch?: NewImage
}

/** Thread `id`'s reply, `current` (or a new one), with `target` in place of its own. */
function retargetedReply(
  current: FollowUp | undefined,
  id: string,
  target: Pick<FollowUp, 'elements' | 'area' | 'sketch'>,
): FollowUp {
  const { elements: _, area: __, sketch: ___, ...rest } = current ?? { id, body: '' }
  return { ...rest, ...target }
}

/** A message box with `picked` in place of the same element, picked before the server answered. */
function settledIn<T extends { elements?: ReviewPickedElement[] }>(
  current: T | undefined,
  picked: ReviewPickedElement,
): T | undefined {
  if (!current?.elements) return current
  return {
    ...current,
    elements: current.elements.map((element) =>
      element.selector === picked.selector && element.route === picked.route
        ? picked
        : element,
    ),
  }
}

/** The message box being written in, when an element in the page is picked for a new comment. */
const DRAFT = 'draft'

/** Draft keys: each draft gets a message box of its own, its reads with it. */
let drafts = 0

interface Draft extends ReviewAnchor {
  /** Which draft this is, from its start. */
  key: number
  body: string
  /** The images pasted or dropped in the message box. */
  images?: NewImage[]
  /** The element picked in the page for it, its target: one at most, never with `area`. */
  elements?: ReviewPickedElement[]
  /** With an area drawn freehand: its picture, sent with the images for Claude. */
  sketch?: NewImage
  app?: boolean
  /** The page the draft was started on: the app may navigate before it is saved. */
  route: string
  url: string
}

/** A draft as the tab keeps it: it gets a new key once it is back. */
type SavedDraft = Omit<Draft, 'key'>

/**
 * The tool in use, with the lines of a drawing so far, on the page, and the
 * thread whose reply a drawing is for (`for`).
 */
type SavedTool =
  | { tool: 'pick' }
  | { tool: 'area'; for?: string }
  | { tool: 'sketch'; lines?: DrawnPoint[][]; for?: string }

// What the tab holds may come from another build of the widget (`npm run
// watch` reloads the page on each), or from the page's own scripts: read in a
// shape the widget cannot draw, it would take the widget down on each load.
type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isList = (value: unknown, item: (entry: unknown) => boolean) =>
  Array.isArray(value) && value.every(item)
const isText = (value: unknown) => typeof value === 'string'
const isNumber = (value: unknown) => typeof value === 'number'
const isImage = (value: unknown) =>
  isFields(value) && isText(value['type']) && isText(value['data'])
const isPoint = (value: unknown) =>
  isFields(value) && isNumber(value['x']) && isNumber(value['y'])
const isNode = (value: unknown) =>
  isFields(value) && isText(value['selector']) && isText(value['tag'])
const isOptionalText = (value: unknown) => value === undefined || isText(value)
const isComponent = (value: unknown) =>
  isFields(value) &&
  isText(value['name']) &&
  isList(value['path'], isText) &&
  ['source', 'usedIn', 'usedAt', 'library', 'frame', 'usedFrame'].every((field) =>
    isOptionalText(value[field]),
  )
const isPicked = (value: unknown) =>
  isNode(value) &&
  isFields(value) &&
  isText(value['route']) &&
  (value['component'] === undefined || isComponent(value['component']))
const isArea = (value: unknown) =>
  isFields(value) &&
  ['top', 'left', 'width', 'height'].every((side) => isNumber(value[side])) &&
  isList(value['covers'], isNode) &&
  isList(value['crosses'], isNode) &&
  isFields(value['viewport']) &&
  (value['within'] === undefined || isNode(value['within'])) &&
  (value['strokes'] === undefined || isList(value['strokes'], Array.isArray))

function isSavedDraft(value: unknown): value is SavedDraft {
  return (
    isFields(value) &&
    ['route', 'url', 'body', 'section', 'quote'].every((field) => isText(value[field])) &&
    isNumber(value['occurrence']) &&
    (value['elements'] === undefined || isList(value['elements'], isPicked)) &&
    (value['area'] === undefined || isArea(value['area']))
  )
}

const isSavedPictures = (value: unknown): value is Pick<Draft, 'images' | 'sketch'> =>
  isFields(value) &&
  (value['images'] === undefined || isList(value['images'], isImage)) &&
  (value['sketch'] === undefined || isImage(value['sketch']))

const isSavedTool = (value: unknown): value is SavedTool =>
  isFields(value) &&
  (value['for'] === undefined || isText(value['for'])) &&
  (value['tool'] === 'area' ||
    value['tool'] === 'pick' ||
    (value['tool'] === 'sketch' &&
      (value['lines'] === undefined ||
        isList(value['lines'], (line) => isList(line, isPoint)))))

const isPickedArea = (value: unknown) =>
  isArea(value) && isFields(value) && isText(value['route'])

const isSavedReply = (value: unknown): value is FollowUp =>
  isFields(value) &&
  isText(value['id']) &&
  isText(value['body']) &&
  (value['images'] === undefined || isList(value['images'], isImage)) &&
  (value['sketch'] === undefined || isImage(value['sketch'])) &&
  (value['elements'] === undefined || isList(value['elements'], isPicked)) &&
  (value['area'] === undefined || isPickedArea(value['area']))

/** Thread `id`'s entry: never one the object inherits (`constructor`…). */
const byThread = <T,>(entries: Record<string, T>, id: string): T | undefined =>
  Object.hasOwn(entries, id) ? entries[id] : undefined

/** The replies the tab kept, by thread: those it cannot read are left aside. */
function readReplies(): Record<string, FollowUp> {
  const saved = readSession<unknown>(REPLIES_KEY)
  if (!isFields(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved).filter(
      (entry): entry is [string, FollowUp] =>
        isSavedReply(entry[1]) && entry[1].id === entry[0],
    ),
  )
}

/** Whether the reader wrote or attached anything in reply `reply`. */
const replied = (reply: FollowUp) =>
  !!reply.body.trim() ||
  !!reply.images?.length ||
  !!reply.elements?.length ||
  !!reply.area ||
  !!reply.sketch

/**
 * The replies to keep, by thread, as written; then without their images, then
 * without their drawings' pictures too, for a tab short of room.
 */
function keptReplies(replies: Record<string, FollowUp>): Record<string, FollowUp>[] {
  const kept = Object.entries(replies).filter(([, reply]) => replied(reply))
  const without = (fields: ('images' | 'sketch')[]) =>
    Object.fromEntries(
      kept.map(([id, reply]) => {
        const rest = { ...reply }
        for (const field of fields) delete rest[field]
        return [id, rest]
      }),
    )
  return [Object.fromEntries(kept), without(['images']), without(['images', 'sketch'])]
}

/** The comments being edited to send them again, by thread. */
function readResend(): Record<string, string> {
  const saved = readSession<unknown>(RESEND_KEY)
  if (!isFields(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved).filter((entry): entry is [string, string] => isText(entry[1])),
  )
}

/** The message box the reader was typing in: the draft's (`DRAFT`), or a thread's reply (its id). */
interface SavedFocus extends Caret {
  box: string
}

const isSavedFocus = (value: unknown): value is SavedFocus =>
  isFields(value) &&
  isText(value['box']) &&
  isNumber(value['start']) &&
  isNumber(value['end'])

function readFocus(): SavedFocus | undefined {
  const focus = readSession<unknown>(FOCUS_KEY)
  return isSavedFocus(focus) ? focus : undefined
}

/** The draft the tab kept, with its pictures when they could be kept too. */
function readDraft(): SavedDraft | undefined {
  const draft = readSession<unknown>(DRAFT_KEY)
  if (!isSavedDraft(draft)) return undefined
  const pictures = readSession<unknown>(PICTURES_KEY)
  return isSavedPictures(pictures) ? { ...draft, ...pictures } : draft
}

interface PendingCenter {
  anchor: ReviewAnchor
  path: string
  id?: string
}

interface UiState {
  open: boolean
  view: View
  threadId?: string
  statusFilter: StatusFilter
}

const PAGE_LEVEL: ReviewAnchor = { quote: '', occurrence: 0, section: '' }

/**
 * A draft kept before the page reloaded, as it comes back: once what it is on
 * (its selected text, its area, the elements picked) is on the page again.
 * `late`, past waiting for them, it comes back without the elements still
 * missing, and as a comment on the page if its selected text or area is gone;
 * `null` when nothing the reader wrote or attached is left. `undefined` while
 * it waits. A draft of another page comes back as it was kept.
 */
function restoredDraft(
  root: Element,
  saved: SavedDraft,
  late: boolean,
): SavedDraft | null | undefined {
  const here = window.location.pathname
  if (saved.route !== here) return saved
  const anchored = saved.area
    ? areaReady(root, saved.area)
    : !saved.quote || !!rangeFromAnchor(root, saved)
  const found = (element: ReviewPickedElement) =>
    element.route !== here || !!elementFromAnchor(root, { ...PAGE_LEVEL, element })
  const elements = saved.elements ?? []
  if (anchored && elements.every(found)) return saved
  if (!late) return undefined
  const { route, url, body, images } = saved
  const base: SavedDraft = anchored
    ? { ...saved }
    : { ...PAGE_LEVEL, route, url, body, ...(images ? { images } : {}) }
  delete base.elements
  const left = elements.filter(found)
  const back = left.length ? { ...base, elements: left } : base
  return written(back) ? back : null
}

/** The model Claude worked on the comment with, and the classifier's label. */
function ModelLabel({ comment }: { comment: ReviewComment }) {
  const model = modelOf(comment)
  if (!model) return null
  return (
    <span
      className="an-model"
      data-testid="an-model"
      title={
        model.complexity
          ? `Claude works on ${model.id}: the comment was sorted ${model.complexity}`
          : `Claude works on ${model.id}`
      }
    >
      {model.complexity ? `${model.name} · ${model.complexity}` : model.name}
    </span>
  )
}

/** A git place: its branch (or commit) alone; its worktree's path on hover. */
function Place({ place }: { place: GitPlace }) {
  return (
    <code title={place.worktree && `In the worktree ${place.worktree}`}>
      {placeName(place)}
    </code>
  )
}

/**
 * Where the agents write, at the panel's foot: the project's branch alone;
 * its worktree, when it is not the main checkout, on hover. On the default
 * branch, a hint, not a block.
 */
function GitLabel({ place }: { place: GitNow }) {
  const name = placeName(place)
  return (
    <span
      className={`an-git ${place.default ? 'an-git--default' : ''}`}
      data-testid="an-git"
      title={[
        place.default
          ? `Claude writes on ${name}, the default branch`
          : `Claude writes on ${name}`,
        place.worktree && `in the worktree ${place.worktree}`,
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <Icon name="git-branch" />
      <span className="an-git-name">{name}</span>
      {place.default && <span className="an-visually-hidden">(default branch)</span>}
    </span>
  )
}

/**
 * Where run `run` changed files, kept on the comment; flagged when its
 * branch, commit or worktree changed during the run.
 */
function WrittenOn({
  comment,
  run,
}: {
  comment: ReviewComment
  run?: string | undefined
}) {
  const wrote = writtenOn(comment, run)
  if (!wrote) return null
  const { place, from, switched } = wrote
  // The branch alone does not show a move between worktrees on the same branch.
  const elsewhere = (other: GitPlace) =>
    placeName(other) === placeName(place) && ' in another worktree'
  return (
    <div
      className={`an-written ${from || switched ? 'an-written--moved' : ''}`}
      data-testid="an-written"
    >
      <Icon name="git-branch" />
      <span>
        {from ? (
          <>
            Started on <Place place={from} />
            {elsewhere(from)}, changed files on <Place place={place} />
          </>
        ) : (
          <>
            Changed files on <Place place={place} />
          </>
        )}
        {switched && (
          <>
            , and also on <Place place={switched} />
            {elsewhere(switched)}
          </>
        )}
      </span>
    </div>
  )
}

/** The diffs of the run at work on `comment`, as far as it got. */
function workingDiff(comment: ReviewComment) {
  const current = comment.events.at(-1)?.run
  return current ? (file: string) => fetchDiff(comment.id, current, file) : undefined
}

/** The page `url` shows, or '' when there is none: a hand-edited comment may hold anything, `//elsewhere.com` included (see `appHref`). */
function pagePath(url: string | undefined): string {
  if (!url) return ''
  try {
    const { pathname, search, hash } = new URL(url)
    return pathname + search + hash
  } catch {
    return ''
  }
}

function scopeLabel(comment: { route: string; url?: string }): string {
  return comment.route === APP_ROUTE
    ? 'Whole app'
    : `Whole page · ${pagePath(comment.url) || comment.route}`
}

/**
 * What a drawn area covers, in a few words: the element a drawing points at,
 * else the elements inside it, else those it cuts through.
 */
function areaContents(area: ReviewArea): string {
  if (area.pointsAt) {
    const { tag, text } = area.pointsAt
    return `points at <${tag}>${text ? ` ${text}` : ''}`
  }
  const nodes = area.covers.length ? area.covers : area.crosses
  const shown = nodes.slice(0, 3).map((node) => `<${node.tag}>`)
  const hidden = nodes.length - shown.length
  const more = area.truncated ? ` +${hidden}…` : hidden ? ` +${hidden}` : ''
  if (shown.length)
    return `${area.covers.length ? 'covers' : 'across'} ${shown.join(' ')}${more}`
  return area.within ? `in <${area.within.tag}>` : 'on the page'
}

const linesOf = (count: number) => (count === 1 ? '1 line' : `${count} lines`)

/** An element, as a target card names it: its text, quoted, else its tag. */
const named = (node: ReviewNode) => (node.text ? `"${node.text}"` : `<${node.tag}>`)

/**
 * What a drawn area holds, as its target card says it: the element a
 * drawing points at, else the texts of the elements inside it, else of those
 * it cuts through.
 */
function areaHolds(area: ReviewArea): string {
  if (area.pointsAt) return `points at ${named(area.pointsAt)}`
  const nodes = area.covers.length ? area.covers : area.crosses
  if (!nodes.length) return area.within ? `in ${named(area.within)}` : 'on the page'
  // A button and the text in it are named alike: once.
  const names = [...new Set(nodes.map(named))]
  const more = names.length > 3 || area.truncated ? ', …' : ''
  return `${area.covers.length ? 'covers' : 'across'} ${names.slice(0, 3).join(', ')}${more}`
}

function areaSummary(area: ReviewArea): string {
  const what = area.strokes
    ? `A drawing of ${linesOf(area.strokes.length)} over ${area.width} × ${area.height} px`
    : `An area of ${area.width} × ${area.height} px`
  return `${what}, drawn in a ${area.viewport.width} × ${area.viewport.height} window`
}

/**
 * A press on the widget stays in it: a menu of the page closing on a press
 * outside it (Radix, MUI) stays open, so its items can be picked. A button
 * leaves the focus where it is, for the menus closing when the focus leaves.
 */
function keepPress(event: SyntheticEvent) {
  event.stopPropagation()
  const target = event.target
  if (
    event.type === 'mousedown' &&
    target instanceof Element &&
    target.closest('button')
  ) {
    event.preventDefault()
  }
}

/** The element with the focus, within the shadow roots it is in. */
function focusedElement() {
  let focused = document.activeElement
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement
  return focused instanceof HTMLElement && focused !== document.body ? focused : undefined
}

/**
 * An element chip's title, with a React component: the whole chain, the file,
 * where a root is used, and for a library's element where the project uses
 * that library; then the selector.
 */
function componentTitle(
  component: ReviewComponent,
  tag: string,
  source: string | undefined,
  usedAt: string | undefined,
  selector: string,
) {
  const { name, library, usedIn } = component
  return [
    [...component.path, `<${tag}>`].join(' › '),
    library
      ? `${library}, a library's, used in ${name}${source ? ` at ${source}` : ''}`
      : `In ${name}${source ? ` at ${source}` : ''}`,
    usedIn && `${name} is used in ${usedIn}${usedAt ? ` at ${usedAt}` : ''}`,
    selector,
  ]
    .filter(Boolean)
    .join('\n')
}

export default function App({ root }: { root: Element }) {
  const route = useRoute()
  const {
    theme,
    repository,
    root: projectRoot,
    editor,
    editorIgnored,
  } = useServerSettings()
  const dark = useDark(theme)
  // The chips show a picked element's file once the server placed it.
  useFrames()
  const [saved] = useState(() => readSession<UiState>(UI_KEY))
  const [open, setOpen] = useState(saved?.open ?? false)
  // Where the agents write: shown at the panel's foot while it is open, except
  // while the send hint takes the foot.
  const gitNow = useGitPlace(open)
  // Open since the page loaded, as the tab kept it: it shows up in place, without sliding in.
  const [restored, setRestored] = useState(open)
  // Closed, but still on screen while it leaves.
  const [leaving, setLeaving] = useState(false)
  const [savedLayout] = useState(readLayout)
  // The side of the page the panel and the strip's own place are on.
  const [side, setSide] = useState<Side>(savedLayout.side ?? 'right')
  const [docked, setDocked] = useState(savedLayout.docked ?? false)
  // The width chosen, kept as is: the window, maybe narrower, only caps the one shown.
  const [chosenWidth, setWidth] = useState(savedLayout.width ?? PANEL_WIDTH)
  const [windowSize, setWindow] = useState(viewport)
  // Where the reader put the closed widget's tools, kept as is: the window only keeps them on screen.
  const [strip, setStrip] = useState(savedLayout.strip)
  const [stripSize, setStripSize] = useState<Size>()
  // Where the tools are while they are dragged, from the window's top left corner.
  const [moving, setMoving] = useState<{ left: number; top: number }>()
  const width = clampWidth(chosenWidth)
  const [view, setView] = useState<View>(saved?.view ?? 'page')
  const [threadId, setThreadId] = useState(saved?.threadId)
  /** The messages whose date shows, as `<comment>/<message>`: message ids repeat across threads. */
  const [dated, setDated] = useState<ReadonlySet<string>>(new Set())
  const toggleDate = (key: string) =>
    setDated((keys) => {
      const next = new Set(keys)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    saved?.statusFilter ?? 'open',
  )
  const [dragging, setDragging] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  // The draft kept before the page reloaded, until it is back or given up.
  const [restoring, setRestoring] = useState(readDraft)
  // The one that came back: its message box takes the focus only if it had it.
  const [restoredKey, setRestoredKey] = useState<number>()
  // The message box that had the focus before the page reloaded, until it is back or given up.
  const [refocusing, setRefocusing] = useState(readFocus)
  const [savedTool] = useState(() => {
    const tool = readSession<unknown>(TOOL_KEY)
    return isSavedTool(tool) ? tool : undefined
  })
  const [activeId, setActiveId] = useState<string>()
  const [selectionButton, setSelectionButton] = useState<{
    top: number
    left: number
  }>()
  const [picking, setPicking] = useState(savedTool?.tool === 'pick')
  // The thread whose reply an element in the page is being picked for, or the draft's (`DRAFT`).
  const [attachingTo, setAttachingTo] = useState<string>()
  // What the reader draws over the page: a rectangle, or freehand.
  const [drawing, setDrawing] = useState<false | 'area' | 'sketch'>(
    savedTool?.tool === 'area' || savedTool?.tool === 'sketch' ? savedTool.tool : false,
  )
  // The thread whose reply the drawing is for; else it is the draft's, or starts one.
  const [drawingFor, setDrawingFor] = useState(
    savedTool && savedTool.tool !== 'pick' ? savedTool.for : undefined,
  )
  // The lines a drawing starts from: those drawn before the page reloaded, for
  // the drawing it brings back only (a new one starts from none).
  const [sketchFrom, setSketchFrom] = useState(
    savedTool?.tool === 'sketch' ? savedTool.lines : undefined,
  )
  const [target, setTarget] = useState<Element>()
  // A drawn area shown again: while its chip is hovered, or for a moment once it is clicked.
  const [targetArea, setTargetArea] = useState<ReviewArea>()
  const [flashArea, setFlashArea] = useState<ReviewArea>()
  const [pendingCenter, setPendingCenter] = useState(
    readSession<PendingCenter>(CENTER_KEY),
  )
  const [flash, setFlash] = useState<Element>()
  // Each stopped thread's comment being edited, and each thread's reply being
  // written: moving to another thread keeps them.
  const [resend, setResend] = useState(readResend)
  const [replies, setReplies] = useState(readReplies)
  /** Thread `id`'s reply becomes what `edit` makes of it; none drops it. */
  const editReply = useCallback(
    (id: string, edit: (current: FollowUp | undefined) => FollowUp | undefined) =>
      setReplies((all) => {
        const { [id]: _, ...others } = all
        const next = edit(byThread(all, id))
        return next ? { ...others, [id]: next } : others
      }),
    [],
  )
  // The options ticked so far, under the question (`question`, its message id)
  // that takes several: another question of the thread starts with none.
  const [picked, setPicked] = useState<{
    id: string
    question: string
    labels: string[]
  }>()
  const [created, setCreated] = useState<ReviewComment>()
  const [busy, setBusy] = useState(false)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [below, setBelow] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  // Whether the open conversation follows what arrives.
  const following = useRef(true)
  const inThread = useRef(false)
  // Scrolls the body to its end, set while the body is mounted.
  const scrollToEnd = useRef<() => void>(undefined)
  const hintRow = useRef<HTMLDivElement>(null)
  // The hint row's height with the gap above it, as last measured under the box.
  const hintHeight = useRef(0)
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pendingAnchor = useRef<ReviewAnchor>(undefined)
  const paddingAnimation = useRef<Animation>(undefined)
  // Puts back the page's own inline padding, while the docked panel squeezes it.
  const restorePadding = useRef<() => void>(undefined)
  const layout = useRef({ open, docked, side })
  // Where the focus was when the panel opened: it goes back there once the panel closes.
  const opener = useRef<HTMLElement>(undefined)
  const refocus = useRef(false)
  const dock = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [toTitle, setToTitle] = useState(0)
  const widget = useRef<HTMLDivElement>(null)
  // The list of the keyboard shortcuts, in the panel.
  const [showKeys, setShowKeys] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The menu's button, which opened the settings: the focus goes back to it once they close.
  const settingsButton = useRef<HTMLButtonElement>(null)
  // A newer release: an item in the menu, and a dot on its button until the
  // menu opens, once per version and app.
  const release = useNewerRelease(ANNOTANT_VERSION)
  const [releaseSeen, setReleaseSeen] = useState(() => readLocal(RELEASE_SEEN_KEY))
  const releaseNew = release && releaseSeen !== release.version ? release : undefined

  // The cards' relative dates move on while the panel is open: one timer for
  // every card, and the time gone by while it was closed shows as it opens.
  const [now, setNow] = useState(Date.now)
  const openPanel = useCallback(() => {
    if (!layout.current.open) opener.current = focusedElement()
    setOpen(true)
    setNow(Date.now())
  }, [])
  useEffect(() => {
    if (!open) return undefined
    const timer = setInterval(() => setNow(Date.now()), DATES_EVERY_MS)
    return () => clearInterval(timer)
  }, [open])

  // Once the browser says what the keys type, the shortcuts' labels name them so.
  const [keyboard, setKeyboard] = useState<KeyboardLayout>()
  useEffect(() => {
    void readKeyboard().then(setKeyboard)
  }, [])
  const keysOf = (shortcut: Shortcut) => shortcutLabel(shortcut, { keyboard })
  const ariaKeysOf = (shortcut: Shortcut) => ariaShortcut(shortcut, { keyboard })

  const page = useComments(route)
  const comments = page.comments
  // Closed, for the strip's badge: a thread of any page may need the reader.
  const allShown = !open || view === 'all'
  const all = useAllComments(allShown)
  const asking = all.comments.filter(isAsking)
  const needYou = asking.length
  // The strip's Comments, named with what its badge counts.
  const commentsName =
    needYou > 0
      ? `Comments, ${needYou} ${needYou === 1 ? 'thread needs' : 'threads need'} you`
      : 'Comments'
  // Some agent is on a comment right now. Not from the list of every comment
  // once it stops reloading: it would say so long after.
  const working = [...comments, ...(allShown ? all.comments : [])].some(
    (comment) => comment.state === 'working',
  )
  const watching = page.reachable

  useEffect(() => {
    writeSession(UI_KEY, { open, view, threadId, statusFilter })
  }, [open, view, threadId, statusFilter])

  // Each on its own, so that a tab writes only what was changed in it.
  useEffect(() => writeLayout('side', side === 'left' ? side : undefined), [side])
  useEffect(() => writeLayout('docked', docked), [docked])
  useEffect(() => writeLayout('width', chosenWidth), [chosenWidth])
  useEffect(() => writeLayout('strip', strip), [strip])

  // Like the draft, the replies and the comments edited to send again outlive a
  // reload; too big for the tab, the replies' pictures are left out first.
  useEffect(() => {
    const [first, ...smaller] = keptReplies(replies)
    if (!first || !Object.keys(first).length) {
      writeSession(REPLIES_KEY, undefined)
      return
    }
    if (writeSession(REPLIES_KEY, first)) return
    smaller.some((kept) => writeSession(REPLIES_KEY, kept))
  }, [replies])
  useEffect(() => {
    writeSession(RESEND_KEY, Object.keys(resend).length ? resend : undefined)
  }, [resend])

  // Not while the draft kept is still to come back: it would be forgotten.
  useEffect(() => {
    if (restoring) return
    if (!draft) {
      writeSession(DRAFT_KEY, undefined)
      return
    }
    const { key: _, images: __, sketch: ___, ...kept } = draft
    writeSession(DRAFT_KEY, kept)
  }, [draft, restoring])

  // Too big for the tab's storage, the images are left out, then the drawing's
  // picture: the draft comes back without them.
  const draftImages = draft?.images
  const draftSketch = draft?.sketch
  useEffect(() => {
    if (restoring) return
    const pictures = {
      ...(draftImages?.length ? { images: draftImages } : {}),
      ...(draftSketch ? { sketch: draftSketch } : {}),
    }
    if (!draftImages?.length && !draftSketch) writeSession(PICTURES_KEY, undefined)
    else if (!writeSession(PICTURES_KEY, pictures) && draftSketch)
      writeSession(PICTURES_KEY, { sketch: draftSketch })
  }, [draftImages, draftSketch, restoring])

  // Back once its selected text, its area and its elements are on the page
  // again, for 5 s at most: the app may render after the widget. Never over a
  // draft started meanwhile.
  useEffect(() => {
    if (!restoring) return undefined
    const deadline = Date.now() + PENDING_CENTER_MS
    let frame = 0
    const attempt = () => {
      const back = restoredDraft(root, restoring, Date.now() > deadline)
      if (back === undefined) {
        frame = requestAnimationFrame(attempt)
        return
      }
      if (back) {
        const key = (drafts += 1)
        setDraft((current) => current ?? { ...back, key })
        setRestoredKey(key)
      }
      setRestoring(undefined)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [root, restoring])

  // A drawing keeps its lines as they change (`keepLines`), its tool with them.
  useEffect(() => {
    if (drawing === 'sketch') return
    writeSession(
      TOOL_KEY,
      drawing
        ? { tool: drawing, ...(drawingFor ? { for: drawingFor } : {}) }
        : picking
          ? { tool: 'pick' }
          : undefined,
    )
  }, [drawing, drawingFor, picking])

  // The quote of the comment being written stays marked once the selection is gone,
  // on its own page only: the app may navigate before it is saved.
  const draftHere = draft?.route === route
  const draftQuote = view === 'page' && draftHere ? draft.quote : undefined
  const { occurrence = 0, prefix, suffix, occurrences } = draft ?? {}
  useEffect(() => {
    const drafted = draftQuote
      ? {
          section: '',
          quote: draftQuote,
          occurrence,
          ...(prefix ? { prefix } : {}),
          ...(suffix ? { suffix } : {}),
          ...(occurrences ? { occurrences } : {}),
        }
      : undefined
    // Once per frame: a page that streams its content changes many times a frame.
    let frame = 0
    const paint = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => paintHighlights(root, drafted))
    }
    paintHighlights(root, drafted)
    const observer = new MutationObserver(paint)
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      clearHighlights()
    }
  }, [root, draftQuote, occurrence, prefix, suffix, occurrences])

  useEffect(() => {
    const select = () => {
      const selection = window.getSelection()
      if (!selection) return
      const quoted = quoteFromSelection(root, selection)
      if (!quoted) {
        setSelectionButton(undefined)
        return
      }
      pendingAnchor.current = quoted.anchor
      // The quote's first character: a drag may start past the end of the line above.
      const rect = startRect(quoted.range ?? selection.getRangeAt(0))
      setSelectionButton({ top: rect.top - 40, left: rect.left })
    }
    // Once per frame: a drag changes the selection many times a frame.
    let frame = 0
    const onSelectionChange = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        select()
      })
    }
    const onScroll = () => setSelectionButton(undefined)
    document.addEventListener('selectionchange', onSelectionChange)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', onSelectionChange)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [root])

  // Floating: the panel floats over the page, which is left untouched. Docked: the page is squeezed,
  // in step with the panel as it opens, closes, widens or narrows; at once while it is dragged.
  // Through `html`'s padding, which hosts leave alone: libraries pad `body` for a modal's scrollbar.
  // On the panel's side: moved to the other, the page is squeezed there at once.
  useEffect(() => {
    const html = document.documentElement
    const padding = side === 'left' ? 'paddingLeft' : 'paddingRight'
    const from = getComputedStyle(html)[padding]
    paddingAnimation.current?.cancel()
    restorePadding.current?.()
    restorePadding.current =
      open && docked ? setInlineStyle(html, `padding-${side}`, `${width}px`) : undefined
    const moved =
      side === layout.current.side &&
      (open !== layout.current.open || docked !== layout.current.docked)
    layout.current = { open, docked, side }
    if (!moved || matchMedia(REDUCED_MOTION).matches) return
    if (getComputedStyle(html)[padding] === from) return
    paddingAnimation.current = html.animate([{ [padding]: from, offset: 0 }], {
      duration: open ? PANEL_IN_MS : PANEL_OUT_MS,
      easing: open ? 'ease-out' : 'ease-in',
    })
  }, [open, docked, width, side])

  useEffect(
    () => () => {
      paddingAnimation.current?.cancel()
      restorePadding.current?.()
      restorePadding.current = undefined
    },
    [],
  )

  useEffect(() => {
    if (!leaving) return undefined
    const timer = setTimeout(() => setLeaving(false), PANEL_OUT_MS)
    return () => clearTimeout(timer)
  }, [leaving])

  const close = () => {
    setOpen(false)
    setSettingsOpen(false)
    setRestored(false)
    setAttachingTo(undefined)
    setLeaving(true)
    refocus.current = true
  }

  // Back to the button that opened the panel, or to the strip's Comments when it is gone with the panel.
  useEffect(() => {
    if (open || !refocus.current) return
    refocus.current = false
    const back = opener.current?.isConnected
      ? opener.current
      : dock.current?.querySelector<HTMLElement>('.an-comments')
    opener.current = undefined
    back?.focus()
  }, [open])

  useEffect(() => {
    if (toTitle) title.current?.focus()
  }, [toTitle])

  // The strip goes along, to the same place on the other side: moved back, it is where it was.
  const toggleSide = () => {
    setSide(side === 'left' ? 'right' : 'left')
    setStrip((place) => place && mirrorPlace(place))
  }

  const toggleDocked = () => {
    setDocked(!docked)
    setWidth(docked ? PANEL_WIDTH : clampWidth(window.innerWidth / 2))
  }

  useEffect(() => {
    const fit = () => setWindow(viewport())
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  // The tools' size, to keep all of them on screen: it changes as a tool in progress shows its Cancel.
  useEffect(() => {
    const tools = dock.current
    if (open || !tools) return undefined
    const measure = () =>
      setStripSize((size) =>
        size?.width === tools.offsetWidth && size.height === tools.offsetHeight
          ? size
          : { width: tools.offsetWidth, height: tools.offsetHeight },
      )
    measure()
    const resizes = new ResizeObserver(measure)
    resizes.observe(tools)
    return () => resizes.disconnect()
  }, [open])

  // The count of the threads that need the reader sticks out of the strip's corner: on screen too.
  const shownStrip =
    strip && stripSize
      ? fitPlace(strip, stripSize, windowSize, needYou > 0 ? NEEDS_YOU_REACH : 0)
      : strip

  /** Puts the tools at `box`, from the corner nearest to it, within the window. */
  const placeStrip = (box: Box) => {
    const bounds = viewport()
    setStrip(fitPlace(placeOf(box, bounds), box, bounds))
  }

  // By the grip only, so that the tools keep their clicks: the click ending a drag lands on it.
  const startMove = (event: ReactMouseEvent) => {
    const tools = dock.current
    if (event.button !== 0 || !tools) return
    const from = tools.getBoundingClientRect()
    const grab = { x: event.clientX - from.left, y: event.clientY - from.top }
    const size = { width: from.width, height: from.height }
    let to: { left: number; top: number } | undefined
    const html = document.documentElement
    const restoreCursor = setInlineStyle(html, 'cursor', 'grabbing')
    const restoreSelect = setInlineStyle(html, 'user-select', 'none')
    const onMove = (move: MouseEvent) => {
      to = fitBox(move.clientX - grab.x, move.clientY - grab.y, size, viewport())
      setMoving(to)
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      restoreCursor()
      restoreSelect()
      if (to) placeStrip({ ...to, ...size })
      setMoving(undefined)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  const moveByKey = (event: ReactKeyboardEvent) => {
    const step = event.shiftKey ? 50 : 10
    const by = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[event.key]
    const box = dock.current?.getBoundingClientRect()
    if (!by || !box) return
    // Not the page's, nor the widget's shortcuts on the arrows.
    event.preventDefault()
    event.stopPropagation()
    const [dx = 0, dy = 0] = by
    placeStrip({
      left: box.left + dx,
      top: box.top + dy,
      width: box.width,
      height: box.height,
    })
  }

  const resizeTo = (move: MouseEvent) => {
    setWidth(
      clampWidth(side === 'left' ? move.clientX : window.innerWidth - move.clientX),
    )
  }

  const startResize = (event: ReactMouseEvent) => {
    event.preventDefault()
    setDragging(true)
    const html = document.documentElement
    const restoreCursor = setInlineStyle(html, 'cursor', 'col-resize')
    const restoreSelect = setInlineStyle(html, 'user-select', 'none')
    const onUp = () => {
      setDragging(false)
      document.removeEventListener('mousemove', resizeTo)
      document.removeEventListener('mouseup', onUp)
      restoreCursor()
      restoreSelect()
    }
    document.addEventListener('mousemove', resizeTo)
    document.addEventListener('mouseup', onUp)
  }

  // One flash at a time, an element's or an area's: the timer clears both.
  const flashOn = useCallback((element?: Element, area?: ReviewArea) => {
    setFlash(element)
    setFlashArea(area)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => {
      setFlash(undefined)
      setFlashArea(undefined)
    }, FLASH_MS)
  }, [])

  const spotlight = useCallback(
    (element: Element, id?: string) => {
      element.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })
      if (id) setActiveId(id)
      flashOn(element)
    },
    [flashOn],
  )

  const spotlightArea = useCallback(
    (area: ReviewArea, id?: string) => {
      scrollToArea(root, area)
      if (id) setActiveId(id)
      flashOn(undefined, area)
    },
    [root, flashOn],
  )

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  // The jump is for the page that loads right after the chip's click: whether this
  // is its page or the app sent the reader elsewhere, it must not wait for a later visit.
  useEffect(() => {
    writeSession(CENTER_KEY, undefined)
  }, [])
  if (pendingCenter && route !== pendingCenter.path) setPendingCenter(undefined)

  useEffect(() => {
    if (!pendingCenter || route !== pendingCenter.path) return undefined
    const deadline = Date.now() + PENDING_CENTER_MS
    let frame = 0
    const { anchor, id } = pendingCenter
    const attempt = () => {
      const { area } = anchor
      const late = Date.now() > deadline
      // An area waits for the page to be laid out; past the deadline, it shows where it was.
      const element = area ? undefined : elementFromAnchor(root, anchor)
      if (!late && !element && !(area && areaReady(root, area))) {
        frame = requestAnimationFrame(attempt)
        return
      }
      if (area) spotlightArea(area, id)
      else if (element) spotlight(element, id)
      setPendingCenter(undefined)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [pendingCenter, root, route, spotlight, spotlightArea])

  const startDraft = useCallback(
    (
      anchor: ReviewAnchor,
      body = '',
      images?: NewImage[],
      elements?: ReviewPickedElement[],
    ) => {
      setDraft({
        ...anchor,
        key: (drafts += 1),
        body,
        ...(images?.length ? { images } : {}),
        ...(elements?.length ? { elements } : {}),
        route: window.location.pathname,
        url: pageUrl(window.location.href),
      })
      setView('page')
      setThreadId(undefined)
      openPanel()
      setPicking(false)
      setAttachingTo(undefined)
      setDrawing(false)
      setSelectionButton(undefined)
      window.getSelection()?.removeAllRanges()
    },
    [openPanel],
  )

  // Drawn or pointed at from a page-level draft, or over another area, the area
  // or the element takes the place of its target, after what the reader had
  // written and attached; a draft on a text starts over.
  const kept = view === 'page' && draft && draftHere && !draft.quote ? draft : undefined
  const keptBody = kept?.body ?? ''
  const keptImages = kept?.images

  /** Drawn for a reply, the area is its target; else the draft's, or a new one's. */
  const placeArea = useCallback(
    (anchor: ReviewAnchor, sketch?: NewImage) => {
      const { area } = anchor
      if (drawingFor && area) {
        setDrawing(false)
        setDrawingFor(undefined)
        editReply(drawingFor, (current) =>
          retargetedReply(current, drawingFor, {
            area: { ...area, route: window.location.pathname },
            ...(sketch ? { sketch } : {}),
          }),
        )
        return
      }
      startDraft({ ...anchor, ...(sketch ? { sketch } : {}) }, keptBody, keptImages)
    },
    [drawingFor, editReply, startDraft, keptBody, keptImages],
  )
  const drawArea = useCallback(
    (rect: ReviewBox) => placeArea(anchorFromArea(root, rect)),
    [root, placeArea],
  )
  // Drawn freehand, the area is the lines' box, and Claude gets their picture too,
  // wider: what an arrow points at is in it.
  const drawSketch = useCallback(
    (lines: DrawnPoint[][]) => {
      const drawn = anchorFromDrawing(root, lines)
      if (!drawn) return
      const { anchor, rect, reach, strokes } = drawn
      placeArea(anchor, drawingImage(reach, rect, strokes, root))
    },
    [root, placeArea],
  )

  /** An element pointed at in the page, as a new comment's message holds it: on the page it is on. */
  const pickedOf = useCallback(
    (
      element: Element,
      held?: HeldComponent,
      settled?: (picked: ReviewPickedElement) => void,
    ): ReviewPickedElement | undefined => {
      const { element: found } = anchorFromElement(root, element)
      if (!found) return undefined
      const pickedOn = window.location.pathname
      // Its React component, on a dev server: the chip shows its file once the server placed it.
      const pending = new Set<string>()
      const component = componentOf(element, lookupFrame, held, pending)
      if (component) pending.add(component.frame ?? '').add(component.usedFrame ?? '')
      // Which of its positions are a library's decides the component named: read again once known.
      const settle = async () => {
        await askFrames([...pending])
        const known = componentOf(element, lookupFrame, held)
        if (settled && known && JSON.stringify(known) !== JSON.stringify(component)) {
          settled({ ...found, component: known, route: pickedOn })
        }
      }
      void settle()
      return { ...found, ...(component ? { component } : {}), route: pickedOn }
    },
    [root],
  )

  // Pointing at an element is a shortcut: a draft whose message box holds it.
  const pickElement = useCallback(
    (element: Element, held?: HeldComponent) => {
      const added = pickedOf(element, held, (settled) =>
        setDraft((current) => settledIn(current, settled)),
      )
      if (!kept) {
        startDraft(PAGE_LEVEL, '', undefined, added && [added])
        return
      }
      setDraft(added ? { ...untargeted(kept), elements: [added] } : kept)
      setView('page')
      setThreadId(undefined)
      openPanel()
      setPicking(false)
    },
    [pickedOf, kept, startDraft, openPanel],
  )

  /**
   * The selection's Comment button: the text becomes the target of the comment
   * being written, after its message and images (one target per message: the
   * elements picked go); else of a new one.
   */
  const quoteSelection = () => {
    const anchor = pendingAnchor.current
    if (!anchor) return
    if (draft && written(draft)) startDraft(anchor, draft.body, draft.images)
    else startDraft(anchor)
  }

  const cancelPick = useCallback(() => setPicking(false), [])

  const cancelDraw = useCallback(() => {
    setDrawing(false)
    setDrawingFor(undefined)
  }, [])

  const keepLines = useCallback(
    (lines: DrawnPoint[][]) => {
      writeSession(TOOL_KEY, {
        tool: 'sketch',
        ...(lines.length ? { lines } : {}),
        ...(drawingFor ? { for: drawingFor } : {}),
      })
    },
    [drawingFor],
  )

  /** `forThread`: the drawing is the target of that thread's reply. */
  const startDrawing = (tool: 'area' | 'sketch', forThread?: string) => {
    setSketchFrom(undefined)
    setPicking(false)
    setAttachingTo(undefined)
    setSelectionButton(undefined)
    setDrawingFor(forThread)
    setDrawing(tool)
  }

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await task()
      return true
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Request failed', true)
      return false
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!draft || !written(draft)) return
    const {
      key: _,
      app,
      body,
      images: attached,
      elements,
      sketch,
      route: startedOn,
      url,
      ...anchor
    } = draft
    // The drawing's picture goes last, while the message has room for it, and
    // the area says so: the agent never takes one of the reader's for it.
    const pictured = !!sketch && fits([...(attached ?? []), sketch])
    if (sketch && !pictured) toast(PICTURE_LEFT_OUT)
    const images = pictured ? [...(attached ?? []), sketch] : attached
    // With a target, the comment is about its page; else the box says which.
    const targeted = !!elements?.length || !!anchor.area || !!anchor.quote
    await run(async () => {
      const comment = await createComment({
        anchor:
          pictured && anchor.area
            ? { ...anchor, area: { ...anchor.area, pictured: true } }
            : anchor,
        body,
        route: app && !targeted ? APP_ROUTE : startedOn,
        url,
        ...(images?.length ? { images } : {}),
        ...(elements?.length ? { elements } : {}),
      })
      setCreated(comment)
      setDraft(undefined)
      setThreadId(comment.id)
      setActiveId(comment.id)
      toast('Comment saved')
    })
  }

  const jump = (comment: ReviewComment) => {
    setActiveId(comment.id)
    setThreadId(comment.id)
    scrollToComment(root, comment.anchor)
  }

  /** A bubble on the page, there only while the panel is open: its thread, in the panel. */
  const openFromPage = (comment: ReviewComment) => {
    // Like Escape, never at the cost of what the reader is writing.
    if (draft && written(draft)) return
    setDraft(undefined)
    setView('page')
    openPanel()
    jump(comment)
    // The bubble stays on the page: the focus goes to the thread it opened.
    setToTitle((times) => times + 1)
  }

  const thread = threadId
    ? (comments.find((comment) => comment.id === threadId) ??
      all.comments.find((comment) => comment.id === threadId) ??
      (created?.id === threadId ? created : undefined))
    : undefined

  const drafting = view === 'page' && !!draft
  const openedId = drafting ? undefined : thread?.id
  // The thread the message box writes in, whatever its state: while it waits
  // for an agent or one works on it, the message joins the thread for it. A
  // stopped thread has its own, which sends the comment again.
  const replying = !drafting && thread && !paused(thread) ? thread : undefined
  /** The open thread, while an agent works on it. */
  const atWork = replying?.state === 'working' ? replying : undefined
  /** The same, or while it waits for an agent a session can start: what the strip above the message box shows. */
  const awaited =
    replying && isActive(replying) && (atWork || watching) ? replying : undefined
  const ownReply = replying ? byThread(replies, replying.id) : undefined
  const reply = ownReply?.body ?? ''
  const replyImages = ownReply?.images ?? []
  const replyElements = ownReply?.elements ?? []
  const replyArea = ownReply?.area
  const replyingId = replying?.id
  // The message box an element is picked for: the draft's, or the reply's.
  const writingIn = drafting ? DRAFT : replyingId

  // The message box with the focus and its caret are kept as the reader
  // writes, and as the page goes: the caret moves without a render. Not while
  // the box kept is still to come back: it would be forgotten.
  // What was written last: nothing yet, so that the tab's own is replaced first.
  const keptFocus = useRef<string | null>(null)
  useEffect(() => {
    if (refocusing) return undefined
    const keep = () => {
      const focused = focusedElement()
      const focus: SavedFocus | undefined =
        writingIn &&
        focused instanceof HTMLTextAreaElement &&
        focused.closest('.an-composer-box')
          ? { box: writingIn, start: focused.selectionStart, end: focused.selectionEnd }
          : undefined
      // `undefined` for no box: unlike the `null` of nothing written yet.
      const json = JSON.stringify(focus)
      if (json === keptFocus.current) return
      // Not written, the tab being full: to try again.
      keptFocus.current = writeSession(FOCUS_KEY, focus) ? json : null
    }
    keep()
    window.addEventListener('pagehide', keep)
    return () => window.removeEventListener('pagehide', keep)
  })
  // Forgotten once any message box is there: its own took the focus as it
  // mounted, or left it to what had it. Or past waiting for it: its thread is
  // gone, or the reader is elsewhere. The draft that came back is then a draft
  // like another: shown again, its box takes the focus.
  const settling = !!refocusing || restoredKey !== undefined
  useEffect(() => {
    if (!settling || restoring) return undefined
    const timer = setTimeout(
      () => {
        setRefocusing(undefined)
        setRestoredKey(undefined)
      },
      writingIn ? 0 : PENDING_CENTER_MS,
    )
    return () => clearTimeout(timer)
  }, [settling, restoring, writingIn])
  /** The caret `box` comes back with: none unless it had the focus when the page reloaded. */
  const caretOf = (box: string) => (refocusing?.box === box ? refocusing : undefined)

  // The picker goes with the message box it picks for: off while the reader is elsewhere.
  const picksFor = open && attachingTo === writingIn ? writingIn : undefined

  /** The element picked is the message's target, in place of the one it had. */
  const attachElement = useCallback(
    (element: Element, held?: HeldComponent) => {
      setAttachingTo(undefined)
      const added = pickedOf(element, held, (settled) => {
        if (writingIn === DRAFT) {
          setDraft((current) => settledIn(current, settled))
        } else if (writingIn) {
          editReply(writingIn, (current) => settledIn(current, settled))
        }
      })
      if (!added) return
      if (writingIn === DRAFT) {
        setDraft((current) => current && { ...untargeted(current), elements: [added] })
        return
      }
      if (!writingIn) return
      editReply(writingIn, (current) =>
        retargetedReply(current, writingIn, { elements: [added] }),
      )
    },
    [editReply, pickedOf, writingIn],
  )

  /**
   * A message box's target slot: with no target, what to point at; else the
   * target's card, its action picking another in its place, and ✕.
   */
  const targetSlot = (
    forThread: string | undefined,
    element: ReviewPickedElement | undefined,
    area: ReviewArea | undefined,
    areaRoute: string,
    remove: () => void,
  ) => {
    const box = forThread ?? DRAFT
    const pickHere = () => {
      setDrawing(false)
      setAttachingTo(picksFor === box ? undefined : box)
    }
    if (element) {
      const onThisPage = element.route === route
      const show = () =>
        setTarget(
          onThisPage ? elementFromAnchor(root, { ...PAGE_LEVEL, element }) : undefined,
        )
      // Its React component: the path before its tag, its file in place of its selector.
      const { component } = element
      const source = component && (component.source ?? sourceOf(component.frame))
      const usedAt = component && (component.usedAt ?? sourceOf(component.usedFrame))
      return (
        <div
          className="an-target"
          data-testid="an-picked"
          title={
            component
              ? componentTitle(component, element.tag, source, usedAt, element.selector)
              : undefined
          }
          onMouseEnter={show}
          onMouseLeave={() => setTarget(undefined)}
        >
          <div className="an-target-text">
            <span className="an-target-title">
              {component?.path.length ? (
                <span className="an-element-path">{component.path.join(' › ')} ›</span>
              ) : null}
              <code>&lt;{element.tag}&gt;</code>
              <span>{element.text || element.selector}</span>
            </span>
            <span className="an-target-detail">{source ?? element.selector}</span>
          </div>
          <Button
            small
            variant="tertiary"
            aria-pressed={picksFor === box}
            title={`Point at another element (${keysOf('pick')})`}
            onClick={pickHere}
          >
            Repick
          </Button>
          <IconButton
            icon="x"
            label={`Remove the element <${element.tag}>`}
            onClick={() => {
              setTarget(undefined)
              remove()
            }}
          />
        </div>
      )
    }
    if (area) {
      const drawn = !!area.strokes
      const show = () => setTargetArea(areaRoute === route ? area : undefined)
      return (
        <div
          className="an-target"
          data-testid="an-target-area"
          title={areaSummary(area)}
          onMouseEnter={show}
          onMouseLeave={() => setTargetArea(undefined)}
        >
          <div className="an-target-text">
            <span className="an-target-title">
              <Icon name={drawn ? 'pencil' : 'frame'} />
              <code>
                {drawn
                  ? linesOf(area.strokes?.length ?? 0)
                  : `${area.width} × ${area.height}`}
              </code>
            </span>
            <span className="an-target-detail">{areaHolds(area)}</span>
          </div>
          <Button
            small
            variant="tertiary"
            onClick={() => startDrawing(drawn ? 'sketch' : 'area', forThread)}
          >
            {drawn ? 'Redraw' : 'Reframe'}
          </Button>
          <IconButton
            icon="x"
            label={drawn ? 'Remove the drawing' : 'Remove the area'}
            onClick={() => {
              setTargetArea(undefined)
              remove()
            }}
          />
        </div>
      )
    }
    return (
      <div className="an-target-empty">
        <span>Point at:</span>
        <button
          type="button"
          className="an-target-tool"
          aria-pressed={picksFor === box}
          title={`Point at an element in the page (${keysOf('pick')})`}
          aria-keyshortcuts={ariaKeysOf('pick')}
          onClick={pickHere}
        >
          Element
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          className="an-target-tool"
          title="Draw an area over the page"
          onClick={() => startDrawing('area', forThread)}
        >
          Area
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          className="an-target-tool"
          title="Draw on the page"
          onClick={() => startDrawing('sketch', forThread)}
        >
          Drawing
        </button>
      </div>
    )
  }

  // The comment the reader is writing, shown again rather than lost, as Escape keeps it.
  const showDraft = useCallback(() => {
    setDrawing(false)
    setView('page')
    setThreadId(undefined)
    openPanel()
  }, [openPanel])

  /** Comments, from its shortcut or the strip's (when threads need the reader): the panel, on those threads if any. */
  const openComments = () => {
    // A tool in progress stops: the panel would open over it, inert while the reader draws.
    setDrawing(false)
    setPicking(false)
    if (needYou > 0) {
      setView('all')
      setStatusFilter('asking')
      // A single thread: opened at once, the filtered list behind it.
      setThreadId(needYou === 1 ? asking[0]?.id : undefined)
    }
    openPanel()
    // The strip is gone with the panel: the focus goes into it.
    setToTitle((times) => times + 1)
  }

  /**
   * The strip's Comments: the threads that need the reader if any, else a new
   * comment on the page, or the one the reader was writing, its box focused.
   */
  const commentFromStrip = () => {
    if (needYou > 0) {
      openComments()
      return
    }
    setPicking(false)
    if (draft && written(draft)) showDraft()
    else startDraft(PAGE_LEVEL)
  }

  /** What each keyboard shortcut does, with the state of this render. */
  const onShortcut = useRef<(shortcut: Shortcut) => void>(undefined)
  useLayoutEffect(() => {
    onShortcut.current = (shortcut) => {
      if (shortcut === 'comment') {
        if (draft && written(draft)) showDraft()
        else if (selectionButton && pendingAnchor.current)
          startDraft(pendingAnchor.current)
        else startDraft(PAGE_LEVEL)
      } else if (shortcut === 'pick') {
        // While the reader writes, the element goes into their message, as with its button.
        if (open && writingIn) {
          setDrawing(false)
          setAttachingTo(picksFor ? undefined : writingIn)
          return
        }
        setDrawing(false)
        setPicking((value) => !value)
      } else if (shortcut === 'panel') {
        if (open) close()
        else openComments()
      } else {
        if (draft && written(draft)) {
          showDraft()
          return
        }
        // Not loaded yet, or not there to load: no list to move through.
        if (!page.loaded) return
        if (!page.reachable) {
          toast('No Claude session is watching. Run /annotant:annotant.', true)
          return
        }
        // In the panel's order, around from one end to the other.
        const listed = comments.toSorted(byPanelOrder)
        if (!listed.length) {
          toast('No comments on this page')
          return
        }
        const at =
          view === 'page' && !drafting
            ? listed.findIndex(({ id }) => id === threadId)
            : -1
        const step = STEPS[shortcut]
        const index =
          at < 0
            ? step > 0
              ? 0
              : listed.length - 1
            : (at + step + listed.length) % listed.length
        const to = listed[index]
        if (to) openFromPage(to)
      }
    }
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The page's own handler took the keys first.
      if (event.defaultPrevented || event.repeat) return
      const shortcut = shortcutOf(event)
      if (!shortcut) return
      // The page's fields keep their keys; in the widget's, the arrows select text.
      const field = fieldOf(event, widget.current)
      if (field === 'page' || (field && (shortcut === 'next' || shortcut === 'previous')))
        return
      event.preventDefault()
      onShortcut.current?.(shortcut)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const cancelAttach = useCallback(() => setAttachingTo(undefined), [])
  const asked = replying && isAsking(replying) ? replying.messages.at(-1) : undefined
  const offered = !!asked?.options?.length
  const ticked = (comment: ReviewComment, question: ReviewMessage) =>
    picked?.id === comment.id && picked.question === question.id ? picked.labels : []

  // From the state at the time of the click: two quick clicks both count.
  const toggle = (comment: ReviewComment, question: ReviewMessage, label: string) =>
    setPicked((current) => {
      const labels =
        current?.id === comment.id && current.question === question.id
          ? current.labels
          : []
      return {
        id: comment.id,
        question: question.id,
        labels: labels.includes(label)
          ? labels.filter((other) => other !== label)
          : [...labels, label],
      }
    })

  // To the conversation's end, and following it from there: the reader's own
  // message may not grow the body, as it takes the place of the message box.
  // Only while a conversation is open: a send ends after the reader may have left it.
  const toLatest = () => {
    if (!inThread.current) return
    following.current = true
    scrollToEnd.current?.()
  }

  /**
   * The reader's answer: the options they chose, then what they typed, unless
   * `withText` is false. One click on a single answer sends it alone: a draft
   * the reader was still writing stays in the box.
   */

  const sendReply = (comment: ReviewComment, choices: string[], withText = true) =>
    void run(async () => {
      const own = withText ? byThread(replies, comment.id) : undefined
      const text = own?.body.trim() ?? ''
      const attached = own?.images ?? []
      const elements = own?.elements ?? []
      const sketch = own?.sketch
      // As a new comment's: the drawing's picture last, while the message has room.
      const pictured = !!sketch && fits([...attached, sketch])
      if (sketch && !pictured) toast(PICTURE_LEFT_OUT)
      const images = pictured ? [...attached, sketch] : attached
      const area =
        own?.area && (pictured ? { ...own.area, pictured: true as const } : own.area)
      await updateComment(comment.id, {
        ...(choices.length ? { choices } : {}),
        ...(text ? { followUp: text } : {}),
        ...(images.length ? { images } : {}),
        ...(elements.length ? { elements } : area ? { area } : {}),
      })
      if (own) editReply(comment.id, () => undefined)
      setPicked(undefined)
      setAttachingTo(undefined)
      toLatest()
    })

  // A conversation opens on its latest message; any other view, at its top.
  const screen = openedId ? `thread:${openedId}` : drafting ? 'draft' : view
  useLayoutEffect(() => {
    if (!scroller) return
    inThread.current = screen.startsWith('thread:')
    scroller.scrollTo({ top: inThread.current ? scroller.scrollHeight : 0 })
    following.current = true
  }, [scroller, screen])

  // Measured once per frame at most: on scroll, on resize of the body or of
  // its end (the message box grows as the reader types), and when a message
  // grows the content without resizing either.
  useEffect(() => {
    if (!scroller) return undefined
    // At the end before the content grows, it follows; scrolled up past the
    // threshold, it stays. Only the reader scrolls up: following never does,
    // though the browser may nudge it up a little as the content moves.
    const left = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
    let last = scroller.scrollTop
    // How far the body scrolls, as last measured: it follows only when that grows.
    let extent = scroller.scrollHeight - scroller.clientHeight
    // A scroll to the end under way, until it gets there or has had time to:
    // short of the end by then, the reader cut it short.
    let gliding = false
    let glideTimer: ReturnType<typeof setTimeout> | undefined
    const stopGliding = () => {
      gliding = false
      clearTimeout(glideTimer)
    }
    scrollToEnd.current = () => {
      const smooth = !matchMedia(REDUCED_MOTION).matches
      if (smooth) {
        stopGliding()
        gliding = true
        glideTimer = setTimeout(() => {
          gliding = false
          if (left() > NEAR_END) following.current = false
          schedule()
        }, GLIDE_MS)
      }
      scroller.scrollTo({
        top: scroller.scrollHeight - scroller.clientHeight,
        behavior: smooth ? 'smooth' : 'auto',
      })
    }
    const track = () => {
      if (left() <= 1) stopGliding()
      if (left() <= NEAR_END) following.current = true
      else if (!gliding && scroller.scrollTop < last) following.current = false
      last = scroller.scrollTop
    }
    const check = () => {
      const top = scroller.scrollHeight - scroller.clientHeight
      const grew = top > extent
      extent = top
      if (inThread.current && following.current && grew && left() > 1) {
        scrollToEnd.current?.()
      }
      // On its way down, the view needs no button to get there.
      setBelow(!gliding && left() > NEAR_END)
      const end = scroller.querySelector<HTMLElement>('.an-body-end')
      if (!end) return
      const row = hintRow.current
      const endStyle = getComputedStyle(end)
      if (row) hintHeight.current = row.offsetHeight + parseFloat(endStyle.rowGap)
      // Where the end of the body would sit with the hint row under the box,
      // whether the row is there now or in the foot: measured from the content
      // before it, as a stuck end sits wherever the scroll puts it.
      const before = end.previousElementSibling
      const origin = scroller.getBoundingClientRect().top - scroller.scrollTop
      const start = before
        ? before.getBoundingClientRect().bottom -
          origin +
          parseFloat(getComputedStyle(scroller).rowGap)
        : parseFloat(getComputedStyle(scroller).paddingTop)
      const height =
        parseFloat(endStyle.marginTop) + end.offsetHeight + (row ? 0 : hintHeight.current)
      setOverflowing(start + height > scroller.clientHeight)
    }
    let frame = 0
    const schedule = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        check()
      })
    }
    const onScroll = () => {
      track()
      schedule()
    }
    check()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    const resizes = new ResizeObserver(schedule)
    resizes.observe(scroller)
    const end = scroller.querySelector('.an-body-end')
    if (end) resizes.observe(end)
    const mutations = new MutationObserver(schedule)
    mutations.observe(scroller, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(frame)
      stopGliding()
      scrollToEnd.current = undefined
      scroller.removeEventListener('scroll', onScroll)
      resizes.disconnect()
      mutations.disconnect()
    }
  }, [scroller])

  // The page view lists only this page's comments: leaving a draft or a thread
  // for an empty one showed a blank panel, so fall back to the open comments.
  /** The open thread came from a card pressed with the keyboard. */
  const [openedByKeys, setOpenedByKeys] = useState(false)

  const backToList = () => {
    // The button or the message box it came from goes: the focus stays in the panel.
    if (panel.current?.contains(focusedElement() ?? null))
      setToTitle((times) => times + 1)
    setThreadId(undefined)
    setDraft(undefined)
    if (view === 'page' && comments.length === 0) {
      setView('all')
      setStatusFilter('open')
    }
  }

  const composing = drafting || !!replying
  // The draft is about its text, its element or its area: the page is its scope.
  const draftTargeted = !!draft?.quote || !!draft?.area || !!draft?.elements?.length
  const sendHint = <span className="an-send-hint">Enter to send</span>
  const cancelDraft = (
    <Button small variant="tertiary" className="an-composer-cancel" onClick={backToList}>
      Cancel
    </Button>
  )

  // The element the message being written will mark stays outlined, as its
  // text would, when it is on this page.
  const [writtenFor] = (drafting ? draft.elements : replyElements) ?? []
  const outlined =
    target ??
    flash ??
    (writtenFor?.route === route
      ? elementFromAnchor(root, { ...PAGE_LEVEL, element: writtenFor })
      : undefined)
  // The area the message being written was drawn on stays outlined, as its text would.
  const outlinedArea =
    targetArea ??
    flashArea ??
    (drafting && draftHere
      ? draft.area
      : replyArea?.route === route
        ? replyArea
        : undefined)

  const centerOn = (anchor: ReviewAnchor, id?: string) => {
    const element = elementFromAnchor(root, anchor)
    if (element) spotlight(element, id)
  }

  const goToPage = (href: string, anchor: ReviewAnchor, id?: string) => {
    // A hand-edited comment's page may resolve off the app's origin: never go there.
    const url = appUrl(href)
    if (!url) return
    writeSession(CENTER_KEY, { anchor, path: url.pathname, id })
    window.location.assign(url.href)
  }

  /** `href` is the comment's page, visited first when it is not this one (never off the app's origin). */
  const elementChip = (anchor: ReviewAnchor, href?: string, id?: string) => {
    if (!anchor.element) return null
    const onThisPage = !href || appUrl(href)?.pathname === route
    const show = () => setTarget(onThisPage ? elementFromAnchor(root, anchor) : undefined)
    const { component, tag, text, selector } = anchor.element
    // The server's, once sent; while written, as the server placed it for the picker.
    const source = component && (component.source ?? sourceOf(component.frame))
    const usedAt = component && (component.usedAt ?? sourceOf(component.usedFrame))
    return (
      <button
        type="button"
        className="an-element"
        title={
          component ? componentTitle(component, tag, source, usedAt, selector) : selector
        }
        data-testid="an-element"
        onMouseEnter={show}
        onMouseLeave={() => setTarget(undefined)}
        onFocus={show}
        onBlur={() => setTarget(undefined)}
        onClick={(event) => {
          event.stopPropagation()
          if (onThisPage) return centerOn(anchor, id)
          setTarget(undefined)
          goToPage(href, anchor, id)
        }}
      >
        {component?.path.length ? (
          <span className="an-element-path">{component.path.join(' › ')} ›</span>
        ) : null}
        <code>&lt;{tag}&gt;</code>
        <span>{source ? `· ${source}` : text || selector}</span>
      </button>
    )
  }

  /** Like `elementChip`: hovered or focused, the area shows again on the page; clicked, the page scrolls to it. */
  const areaChip = (anchor: ReviewAnchor, href?: string, id?: string) => {
    const { area } = anchor
    if (!area) return null
    const onThisPage = !href || appUrl(href)?.pathname === route
    const show = () => setTargetArea(onThisPage ? area : undefined)
    return (
      <button
        type="button"
        className="an-element an-area-chip"
        title={areaSummary(area)}
        data-testid="an-area-chip"
        onMouseEnter={show}
        onMouseLeave={() => setTargetArea(undefined)}
        onFocus={show}
        onBlur={() => setTargetArea(undefined)}
        onClick={(event) => {
          event.stopPropagation()
          if (onThisPage) return spotlightArea(area, id)
          setTargetArea(undefined)
          goToPage(href, anchor, id)
        }}
      >
        <Icon name={area.strokes ? 'pencil' : 'frame'} />
        <code>
          {area.strokes ? (
            linesOf(area.strokes.length)
          ) : (
            <>
              {area.width} × {area.height}
            </>
          )}
        </code>
        <span>{areaContents(area)}</span>
      </button>
    )
  }

  const anchorDetails = (comment: ReviewComment) => {
    const { anchor } = comment
    return (
      <>
        {anchor.section && <span className="an-section">{anchor.section}</span>}
        {anchor.quote && <blockquote className="an-quote">{anchor.quote}</blockquote>}
        {elementChip(anchor, pagePath(comment.url) || comment.route, comment.id)}
        {areaChip(anchor, pagePath(comment.url) || comment.route, comment.id)}
        {!anchor.quote && !anchor.element && !anchor.area && (
          <span className="an-section">{scopeLabel(comment)}</span>
        )}
      </>
    )
  }

  const deleteButton = (comment: ReviewComment) =>
    !isActive(comment) && (
      <IconButton
        className="an-delete"
        icon="trash"
        label="Delete this discussion"
        danger
        data-testid="an-delete"
        onClick={(event) => {
          event.stopPropagation()
          if (comment.id === threadId) setThreadId(undefined)
          void run(() => deleteComment(comment.id))
        }}
      />
    )

  /** Draws `comment` with `draw`, or says it cannot, and still offers to delete it. */
  const guarded = (comment: ReviewComment, draw: () => ReactNode) => (
    <Boundary
      key={comment.id}
      resetOn={comment}
      fallback={
        <article className="an-item an-summary" data-testid="annotant-error">
          <div className="an-summary-head">
            <span className="an-idle">This comment could not be shown.</span>
            {deleteButton(comment)}
          </div>
        </article>
      }
    >
      {draw}
    </Boundary>
  )

  const renderItem = (comment: ReviewComment) => (
    <article key={comment.id} className="an-item an-discussion">
      <div className="an-item-top">
        <div>
          {anchorDetails(comment)}
          <ModelLabel comment={comment} />
        </div>
        {deleteButton(comment)}
      </div>
      <div className="an-chat">
        {threadOrder(comment.messages).map((message, index, messages) =>
          message.author === 'claude' ? (
            // Its steps were only there to wait on it: an answer shows alone.
            <Message
              key={message.id}
              author="claude"
              at={message.at}
              dated={dated.has(`${comment.id}/${message.id}`)}
              onToggle={() => toggleDate(`${comment.id}/${message.id}`)}
            >
              {message.question ? (
                <Question
                  message={message}
                  repository={repository}
                  live={index === messages.length - 1 && isAsking(comment)}
                  chosen={messages[index + 1]?.choices ?? []}
                  picked={ticked(comment, message)}
                  busy={busy}
                  onToggle={(label) => toggle(comment, message, label)}
                  onAnswer={(choices, withText) => sendReply(comment, choices, withText)}
                />
              ) : (
                <div className="an-bubble an-bubble--claude">
                  <Markdown text={message.body} repository={repository} />
                </div>
              )}
              {message.changed?.length ? (
                <ChangedFiles
                  files={message.changed}
                  added={message.added}
                  deleted={message.deleted}
                  firstLines={message.firstLines}
                  diffOf={
                    message.run
                      ? (file) => fetchDiff(comment.id, message.run ?? '', file)
                      : undefined
                  }
                  editor={editor}
                  editorIgnored={editorIgnored}
                  root={projectRoot}
                />
              ) : null}
              <WrittenOn comment={comment} run={message.run} />
            </Message>
          ) : (
            <Message
              key={message.id}
              author="reader"
              at={message.at}
              dated={dated.has(`${comment.id}/${message.id}`)}
              pending={isPending(message)}
              onToggle={() => toggleDate(`${comment.id}/${message.id}`)}
            >
              {message.images?.length ? (
                <div className="an-images">
                  {message.images.map((name, image) => (
                    <a
                      key={name}
                      href={imageUrl(comment.id, name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open the image"
                    >
                      <img
                        src={imageUrl(comment.id, name)}
                        alt={`Attached image ${image + 1}`}
                        loading="lazy"
                      />
                    </a>
                  ))}
                </div>
              ) : null}
              {message.elements?.length || message.area ? (
                // Its target, above its bubble: older messages may hold several elements.
                <div className="an-msg-elements" data-testid="an-msg-elements">
                  {message.elements?.map((element, place) => (
                    // oxlint-disable-next-line react/no-array-index-key -- the message's elements never move
                    <Fragment key={place}>
                      {elementChip({ ...PAGE_LEVEL, element }, element.route, comment.id)}
                    </Fragment>
                  ))}
                  {message.area &&
                    areaChip(
                      { ...PAGE_LEVEL, area: message.area },
                      message.area.route,
                      comment.id,
                    )}
                </div>
              ) : null}
              {message.body && (
                <div className="an-bubble an-bubble--reader">
                  <Linked text={message.body} repository={repository} />
                </div>
              )}
            </Message>
          ),
        )}
      </div>
      {isActive(comment) &&
        (comment.state === 'working' ? (
          // The files it changed so far and its branch: its step is above the message box.
          <div className="an-run" data-testid="an-working">
            {comment.changed?.length ? (
              <ChangedFiles
                files={comment.changed}
                added={comment.added}
                deleted={comment.deleted}
                diffOf={workingDiff(comment)}
                editor={editor}
                editorIgnored={editorIgnored}
                root={projectRoot}
                version={lastWrite(comment.progress)}
              />
            ) : null}
            <WrittenOn comment={comment} run={comment.events.at(-1)?.run} />
          </div>
        ) : watching ? null : (
          <div className="an-idle" data-testid="an-unwatched">
            No Claude session is watching. Run /annotant:annotant.
          </div>
        ))}
      {paused(comment) && (
        <div className="an-stopped" data-testid="an-cancelled">
          <strong>
            {gaveUp(comment)
              ? 'Claude stopped without finishing.'
              : 'Claude was stopped.'}
          </strong>{' '}
          {comment.cancellation?.changed.length ? (
            <>
              It had already changed{' '}
              {comment.cancellation.changed.map((file, index) => (
                <Fragment key={file}>
                  {index > 0 && ', '}
                  <code>{file}</code>
                </Fragment>
              ))}
              . Those changes are still in the working tree.
            </>
          ) : comment.cancellation?.steps ? (
            `It had looked around (${comment.cancellation.steps} steps) but changed no file.`
          ) : (
            'It had not started yet.'
          )}
          <WrittenOn comment={comment} run={comment.cancellation?.run} />
        </div>
      )}
      {paused(comment) && (
        <form
          className="an-form"
          onClick={(event) => event.stopPropagation()}
          onSubmit={(event) => {
            event.preventDefault()
            const body = (byThread(resend, comment.id) ?? latestText(comment)).trim()
            // With its images or elements, the comment may go again with no words.
            if (!body && !latestAttached(comment)) return
            void run(async () => {
              await updateComment(comment.id, { text: body, cancelled: false })
              setResend((current) => {
                const { [comment.id]: _, ...others } = current
                return others
              })
              toLatest()
            })
          }}
        >
          <Textarea
            aria-label="Edit the comment before sending it again"
            value={byThread(resend, comment.id) ?? latestText(comment)}
            onChange={(event) =>
              setResend((current) => ({ ...current, [comment.id]: event.target.value }))
            }
          />
          <div className="an-actions">
            <Button small type="submit" icon="send" disabled={busy}>
              Send again
            </Button>
          </div>
        </form>
      )}
      <div className="an-actions">
        {isActive(comment)
          ? // The strip above the message box stops a run at work, and a
            // comment a session watches: this one is for an open comment
            // that none does.
            comment.state !== 'working' &&
            !watching && (
              <Button
                small
                variant="secondary"
                data-testid="an-cancel"
                onClick={(event) => {
                  event.stopPropagation()
                  void run(() => updateComment(comment.id, { cancelled: true }))
                }}
              >
                Cancel
              </Button>
            )
          : (isAsking(comment) || answered(comment) || paused(comment)) && (
              <Button
                small
                variant="tertiary"
                onClick={(event) => {
                  event.stopPropagation()
                  void run(() => updateComment(comment.id, { status: 'resolved' }))
                }}
              >
                Resolve
              </Button>
            )}
      </div>
    </article>
  )

  const renderSummary = (comment: ReviewComment, showPage: boolean) => {
    const status = statusOf(comment)
    const href =
      pagePath(comment.url) || (comment.route === APP_ROUTE ? '' : comment.route)
    const messages = comment.messages.length
    const model = modelOf(comment)
    return (
      <article
        key={comment.id}
        data-testid="an-summary"
        className={`an-item an-summary ${comment.state === 'resolved' ? 'an-item--faded' : ''} ${comment.id === activeId ? 'an-item--active' : ''}`}
        onClick={(event) => {
          // A click of no press, from Enter or Space: the card goes, the focus goes to the thread.
          setOpenedByKeys(event.detail === 0)
          if (showPage) setThreadId(comment.id)
          else jump(comment)
        }}
      >
        {/* For the keyboard: behind the card, its click reaches the card's. */}
        <button
          type="button"
          className="an-summary-open"
          aria-label={gist(comment.messages[0]) || 'Open the discussion'}
        />
        <div className="an-summary-head">
          <Chip tone={status}>{STATUS_CHIPS[status]}</Chip>
          {!href ? (
            <span className="an-label">Whole app</span>
          ) : showPage && appHref(href) ? (
            <a
              className="an-page"
              href={appHref(href)}
              title={comment.url ?? href}
              onClick={(event) => event.stopPropagation()}
            >
              <span>{href}</span>
              <Icon name="external" />
            </a>
          ) : showPage ? (
            <span className="an-label" title={comment.url ?? href}>
              {href}
            </span>
          ) : (
            <span className="an-label" title={comment.anchor.section}>
              {comment.anchor.section}
            </span>
          )}
          <DateTime at={comment.createdAt} now={now} />
          {deleteButton(comment)}
        </div>
        <p>{gist(comment.messages[0])}</p>
        {(messages > 2 || model) && (
          <span className="an-author">
            <ModelLabel comment={comment} />
            {model && messages > 2 && ' · '}
            {messages > 2 && `${messages} messages`}
          </span>
        )}
      </article>
    )
  }

  const filtered = all.comments
    .filter(
      (comment) =>
        statusFilter === 'all' ||
        (statusFilter === 'asking'
          ? isAsking(comment)
          : (comment.state === 'resolved') === (statusFilter === 'resolved')),
    )
    .toSorted(byPanelOrder)

  const allCommentsView = () => (
    <>
      <Toggle
        label="Filter by status"
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'open', label: 'Open' },
          { value: 'asking', label: 'Needs you' },
          { value: 'resolved', label: 'Resolved' },
        ]}
      />
      {!all.loaded ? (
        <Spinner size={24} />
      ) : filtered.length === 0 ? (
        <div className="an-empty" data-testid="annotant-empty">
          <Button icon="plus" onClick={() => startDraft(PAGE_LEVEL)}>
            New comment
          </Button>
        </div>
      ) : (
        filtered.map((comment) => guarded(comment, () => renderSummary(comment, true)))
      )}
    </>
  )

  return (
    <div
      ref={widget}
      className="an"
      data-theme={dark ? 'dark' : 'light'}
      // Not the ups: the area drawer and the panel's resize end on the page's.
      onPointerDown={keepPress}
      onMouseDown={keepPress}
      onClick={keepPress}
      onTouchStart={keepPress}
      onTouchEnd={keepPress}
    >
      {/* The marks (frames, drawings, rainbows and their bubbles) show only while
          the panel is open: closed, the page shows as it is. The outlines,
          pickers and drawers below still show what the reader picks or draws. */}
      {open && (
        <>
          <ElementMarks root={root} comments={comments} onOpen={openFromPage} />
          <AreaMarks root={root} comments={comments} onOpen={openFromPage} />
          <QuoteBubbles root={root} comments={comments} onOpen={openFromPage} />
        </>
      )}
      {outlined && <TargetOutline element={outlined} />}
      {outlinedArea && !drawing && <AreaOutline root={root} area={outlinedArea} />}
      {picking && (
        <ElementPicker root={root} onPick={pickElement} onCancel={cancelPick} />
      )}
      {picksFor && (
        <ElementPicker
          root={root}
          hint="Click an element to add it to your message. Escape cancels."
          onPick={attachElement}
          onCancel={cancelAttach}
        />
      )}
      {selectionButton && (
        <Button
          small
          icon="chat"
          className="an-selection an-live"
          data-testid="an-selection"
          title={`Comment on the selected text (${keysOf('comment')})`}
          aria-keyshortcuts={ariaKeysOf('comment')}
          style={{ top: selectionButton.top, left: selectionButton.left }}
          onClick={quoteSelection}
        >
          Comment
        </Button>
      )}

      {/* Under the dock, whose Cancel must stay within reach, and under the panel,
          which is inert while it draws. */}
      {drawing === 'area' && (
        <AreaDrawer root={root} onDraw={drawArea} onCancel={cancelDraw} />
      )}
      {drawing === 'sketch' && (
        <SketchDrawer
          lines={sketchFrom}
          onLines={keepLines}
          onDraw={drawSketch}
          onCancel={cancelDraw}
        />
      )}
      {!open && (
        // Icons only, their names in the tooltips: a tool in progress shows its Cancel.
        <div
          ref={dock}
          role="group"
          aria-label="Annotant tools"
          className="an-dock an-live"
          data-side={side}
          data-moving={moving ? true : undefined}
          style={
            moving
              ? { ...moving, right: 'auto', bottom: 'auto' }
              : shownStrip && placeStyle(shownStrip)
          }
        >
          <button
            type="button"
            className="an-grip"
            aria-label="Move Annotant tools"
            title="Move (drag, or the arrow keys). Double-click to put back"
            onMouseDown={startMove}
            onKeyDown={moveByKey}
            onDoubleClick={() => setStrip(undefined)}
          >
            <Icon name="grip" />
          </button>
          <ToolButton
            icon="frame"
            label="Draw area"
            active={drawing === 'area'}
            onClick={() =>
              drawing === 'area' ? setDrawing(false) : startDrawing('area')
            }
          />
          <ToolButton
            icon="pencil"
            label="Draw"
            active={drawing === 'sketch'}
            onClick={() =>
              drawing === 'sketch' ? setDrawing(false) : startDrawing('sketch')
            }
          />
          <ToolButton
            icon="cursor"
            label="Point at element"
            active={picking}
            title={`${picking ? 'Stop pointing' : 'Point at an element'} (${keysOf('pick')})`}
            aria-keyshortcuts={ariaKeysOf('pick')}
            onClick={() => {
              setDrawing(false)
              setPicking((value) => !value)
            }}
          />
          <span className="an-dock-rule" aria-hidden="true" />
          <button
            type="button"
            className="an-comments"
            aria-label={commentsName}
            title={`${commentsName} (${keysOf('panel')})`}
            aria-keyshortcuts={ariaKeysOf('panel')}
            onClick={commentFromStrip}
          >
            <Icon name="chat" />
            {needYou > 0 && (
              <span className="an-needs-you" aria-hidden="true">
                {needYou}
              </span>
            )}
          </button>
        </div>
      )}

      {(open || leaving) && (
        <section
          ref={panel}
          className={`an-panel an-live ${docked ? 'an-panel--docked' : ''}`}
          style={{ width }}
          data-side={side}
          data-closing={!open || undefined}
          data-restored={restored || undefined}
          data-drawing={drawing || undefined}
          // While the reader draws, the message box must not take Escape or Enter.
          inert={!open || !!drawing}
          aria-label="Annotant"
          data-testid="annotant-panel"
          onKeyDownCapture={(event) => {
            // The list of shortcuts goes first, before the message box's Escape. The
            // picker's comes before both: its own listener, on the document, hears it after.
            if (event.nativeEvent.isComposing) return
            if (event.key !== 'Escape' || !showKeys || picksFor || picking) return
            event.preventDefault()
            event.stopPropagation()
            setShowKeys(false)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.defaultPrevented) return
            if (event.key === '?' && !fieldOf(event.nativeEvent)) {
              event.preventDefault()
              setShowKeys((shown) => !shown)
              return
            }
            // After the message box's Escape, and the picker's (see above).
            if (event.key !== 'Escape' || picksFor || picking) return
            close()
          }}
        >
          <div
            className="an-resize"
            data-dragging={dragging || undefined}
            title="Drag to resize"
            onMouseDown={startResize}
          />
          <header className="an-header">
            <div className="an-title">
              {(thread || drafting) && (
                <IconButton
                  icon="arrow-left"
                  label="Back to the list"
                  autoFocus={openedByKeys}
                  onClick={backToList}
                />
              )}
              <h2 ref={title} tabIndex={-1}>
                {drafting
                  ? 'New comment'
                  : thread
                    ? 'Comment'
                    : view === 'all'
                      ? 'All comments'
                      : 'Comments'}
              </h2>
            </div>
            <div className="an-header-actions">
              {ANNOTANT_DEBUG && <DebugToggle />}
              {view !== 'all' && (
                <IconButton
                  icon="chats"
                  label="All comments"
                  // Only while the draft holds something: the list never costs what the reader wrote.
                  disabled={drafting && written(draft)}
                  onClick={() => {
                    setView('all')
                    setStatusFilter('open')
                    setThreadId(undefined)
                    setDraft(undefined)
                  }}
                />
              )}
              <IconButton
                icon="plus"
                label="New comment"
                keys={keysOf('comment')}
                aria-keyshortcuts={ariaKeysOf('comment')}
                disabled={drafting}
                onClick={() => startDraft(PAGE_LEVEL)}
              />
              {/* What is set once and left: in the menu, out of the way. */}
              <MenuButton
                ref={settingsButton}
                label="More actions"
                dot={releaseNew && `Annotant ${releaseNew.version} is out`}
                onOpen={() => {
                  if (!releaseNew) return
                  writeLocal(RELEASE_SEEN_KEY, releaseNew.version)
                  setReleaseSeen(releaseNew.version)
                }}
                items={[
                  ...(release
                    ? [
                        {
                          icon: 'arrow-up' as const,
                          label: `Annotant ${release.version} is out: what's new`,
                          detail: UPDATE_COMMAND,
                          onSelect: () => window.open(release.url, '_blank', 'noopener'),
                        },
                      ]
                    : []),
                  {
                    icon: docked ? 'collapse-horizontal' : 'expand-horizontal',
                    label: docked ? 'Narrow panel' : 'Widen panel to half the page',
                    onSelect: toggleDocked,
                  },
                  {
                    icon: side === 'left' ? 'panel-right' : 'panel-left',
                    label: side === 'left' ? 'Move to the right' : 'Move to the left',
                    onSelect: toggleSide,
                  },
                  {
                    icon: 'gear',
                    label: 'Settings',
                    onSelect: () => setSettingsOpen(true),
                  },
                ]}
              />
              <IconButton
                icon="x"
                label="Close"
                keys={keysOf('panel')}
                aria-keyshortcuts={ariaKeysOf('panel')}
                onClick={close}
              />
            </div>
          </header>
          {settingsOpen && (
            <SettingsDialog
              onClose={() => {
                setSettingsOpen(false)
                settingsButton.current?.focus()
              }}
            />
          )}
          <div className="an-body" ref={setScroller}>
            {showKeys && (
              <section
                className="an-keys"
                aria-label="Keyboard shortcuts"
                data-testid="an-keys"
              >
                <dl>
                  {SHORTCUT_LIST.map((shortcut) => (
                    <Fragment key={shortcut}>
                      <dt>
                        <kbd>{keysOf(shortcut)}</kbd>
                      </dt>
                      <dd>{SHORTCUTS[shortcut].does}</dd>
                    </Fragment>
                  ))}
                  <dt>
                    <kbd>↑ ↓ ← →</kbd>
                  </dt>
                  <dd>
                    Pointing at an element, out of a text box: to its parent, first child
                    or siblings
                  </dd>
                  <dt>
                    <kbd>Enter</kbd>
                  </dt>
                  <dd>
                    Pointing at an element, out of a text box: pick the one outlined
                  </dd>
                  <dt>
                    <kbd>Escape</kbd>
                  </dt>
                  <dd>
                    Stop pointing or drawing; else close this list; else leave an empty
                    message; else close the panel
                  </dd>
                  <dt>
                    <kbd>?</kbd>
                  </dt>
                  <dd>Show or hide this list</dd>
                </dl>
              </section>
            )}
            <Boundary
              // Somewhere else in the panel, it draws again.
              key={`${view} ${threadId ?? ''} ${drafting}`}
              fallback={
                <div className="an-empty" data-testid="annotant-error">
                  <span className="an-idle">This could not be shown.</span>
                </div>
              }
            >
              {() => (
                <>
                  {view === 'all' &&
                    (thread
                      ? guarded(thread, () => renderItem(thread))
                      : allCommentsView())}
                  {drafting && (draft.section || draft.quote || !draftTargeted) && (
                    <div className="an-form">
                      {draft.section && (
                        <span className="an-section">{draft.section}</span>
                      )}
                      {draft.quote && (
                        <blockquote className="an-quote">{draft.quote}</blockquote>
                      )}
                      {/* With no target, the comment is about this page, or the whole app. */}
                      {!draftTargeted && (
                        <div className="an-draft-scope">
                          <Checkbox
                            checked={!draft.app}
                            onChange={(checked) => setDraft({ ...draft, app: !checked })}
                          >
                            Only on {pagePath(draft.url) || draft.route}
                          </Checkbox>
                        </div>
                      )}
                    </div>
                  )}
                  {view === 'page' &&
                    !drafting &&
                    thread &&
                    guarded(thread, () => renderItem(thread))}
                  {view === 'page' &&
                    !drafting &&
                    !thread &&
                    comments
                      .toSorted(byPanelOrder)
                      .map((comment) =>
                        guarded(comment, () => renderSummary(comment, false)),
                      )}
                </>
              )}
            </Boundary>
            {/* The end of the body: the message box follows the content, and
                sticks to the panel's bottom once the content overflows. */}
            <div className="an-body-end">
              {below && openedId && (
                <button
                  type="button"
                  className="an-scroll-down"
                  aria-label="Scroll to the latest message"
                  title="Scroll to the latest message"
                  onClick={toLatest}
                >
                  <Icon name="chevron-down" />
                </button>
              )}
              {/* Out of the thread's boundary: a step it cannot draw never
                  hides the message box. */}
              <Boundary fallback={null} resetOn={awaited}>
                {() => (
                  // Always there, so that its text changing is what is announced.
                  <span
                    className="an-visually-hidden"
                    role="status"
                    data-testid="an-at-work"
                  >
                    {atWork ? atWorkStatus(atWork.progress?.at(-1)) : ''}
                  </span>
                )}
              </Boundary>
              {awaited && (
                <div className="an-atwork">
                  {/* The button stays out of this boundary: a step that cannot
                      be drawn leaves the run stoppable. */}
                  <Boundary
                    fallback={<div className="an-working">Claude is working on it</div>}
                    resetOn={awaited}
                  >
                    {() =>
                      // Keyed: another thread's step never slides out of this one's.
                      atWork ? (
                        <CurrentStep key={atWork.id} step={atWork.progress?.at(-1)} />
                      ) : (
                        <Waiting
                          key={awaited.id}
                          notifiedAt={openingOf(awaited)?.notifiedAt}
                          reply={isReply(awaited)}
                        />
                      )
                    }
                  </Boundary>
                  {/* Out of the status above: not read again with each change. */}
                  <IconButton
                    className="an-atwork-stop"
                    icon="stop"
                    label="Stop Claude"
                    data-testid="an-cancel"
                    onClick={() =>
                      void run(() => updateComment(awaited.id, { cancelled: true }))
                    }
                  />
                </div>
              )}
              {drafting && (
                <Composer
                  key={draft.key}
                  // Back from a reload, only the box that had the focus takes it.
                  autoFocus={draft.key !== restoredKey}
                  {...(draft.key === restoredKey ? { caret: caretOf(DRAFT) } : {})}
                  value={draft.body}
                  images={draft.images ?? []}
                  // The selected text is the target, shown above: none other.
                  {...(draft.quote
                    ? {}
                    : {
                        target: targetSlot(
                          undefined,
                          draft.elements?.[0],
                          draft.area,
                          draft.route,
                          () => setDraft((current) => current && untargeted(current)),
                        ),
                      })}
                  targeted={!!draft.elements?.length}
                  placeholder="What should change?"
                  sendLabel="Save"
                  disabled={busy}
                  onChange={(body) =>
                    setDraft((current) => current && { ...current, body })
                  }
                  onAttach={(added) =>
                    setDraft(
                      (current) =>
                        current && { ...current, images: adding(current.images, added) },
                    )
                  }
                  onDetach={(index) =>
                    setDraft(
                      (current) =>
                        current && {
                          ...current,
                          images: removing(current.images, index),
                        },
                    )
                  }
                  onSubmit={() => void save()}
                  // While it picks an element, Escape is the picker's alone.
                  onEscape={() => !picksFor && !written(draft) && backToList()}
                />
              )}
              {replying && (
                <Composer
                  key={replying.id}
                  caret={caretOf(replying.id)}
                  value={reply}
                  images={replyImages}
                  target={targetSlot(
                    replying.id,
                    replyElements[0],
                    replyArea,
                    replyArea?.route ?? route,
                    () =>
                      editReply(replying.id, (current) =>
                        retargetedReply(current, replying.id, {}),
                      ),
                  )}
                  targeted={!!replyElements.length || !!replyArea}
                  placeholder={
                    offered
                      ? 'Or answer in your own words…'
                      : isAsking(replying)
                        ? 'Answer Claude…'
                        : isActive(replying)
                          ? 'Add a detail for Claude…'
                          : 'Follow up, clarify, ask for a change…'
                  }
                  disabled={busy}
                  onChange={(value) =>
                    editReply(replying.id, (current) => ({
                      ...current,
                      id: replying.id,
                      body: value,
                    }))
                  }
                  onAttach={(added) =>
                    editReply(replying.id, (current) => ({
                      ...current,
                      id: replying.id,
                      body: current?.body ?? '',
                      images: adding(current?.images, added),
                    }))
                  }
                  onDetach={(index) =>
                    editReply(
                      replying.id,
                      (current) =>
                        current && {
                          ...current,
                          images: removing(current.images, index),
                        },
                    )
                  }
                  // Options already ticked go with the text.
                  onSubmit={() =>
                    sendReply(replying, asked && offered ? ticked(replying, asked) : [])
                  }
                  // Like a new comment's: never at the cost of what the reader wrote.
                  onEscape={() =>
                    !picksFor &&
                    !reply &&
                    !replyImages.length &&
                    !replyElements.length &&
                    !replyArea &&
                    backToList()
                  }
                />
              )}
              {composing && !overflowing && (
                <div className="an-composer-foot" ref={hintRow}>
                  {drafting ? cancelDraft : <span />}
                  {sendHint}
                </div>
              )}
            </div>
          </div>
          <footer className="an-panel-foot">
            <span className="an-composer-brand">
              <img src={working ? antThinking : ant} alt="" draggable={false} />
              <a href={REPOSITORY} target="_blank" rel="noopener noreferrer">
                Annotant v{ANNOTANT_VERSION}
              </a>
            </span>
            {composing && overflowing ? (
              <span className="an-panel-foot-hint">
                {drafting && cancelDraft}
                {sendHint}
              </span>
            ) : (
              gitNow && <GitLabel place={gitNow} />
            )}
          </footer>
        </section>
      )}
      {ANNOTANT_DEBUG && (
        <DebugPanel
          held={[...comments, ...(created ? [created] : [])]}
          {...(openedId ? { current: openedId } : {})}
        />
      )}
      <Toasts />
    </div>
  )
}
