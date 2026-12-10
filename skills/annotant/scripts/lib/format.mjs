// The comments file's format: what every part that reads it agrees on. The
// store writes it; the server, the hooks and the widget read it. Described,
// with the step files, in docs/comments-file.md.

/** The version this code reads and writes; any other is refused. */
export const FORMAT_VERSION = 2

/**
 * Where a comment stands. `open`: waiting for an agent; `working`: an agent
 * claimed it; `asking`: Claude waits on the reader's answer; `answered`:
 * Claude answered a follow-up, and the reader follows up again or resolves it;
 * `stopped`: the reader stopped the run, or its agent ended without
 * finishing; `resolved`: done.
 * @typedef {'open' | 'working' | 'asking' | 'answered' | 'stopped' | 'resolved'} State
 */

/** @type {readonly State[]} */
export const STATES = ['open', 'working', 'asking', 'answered', 'stopped', 'resolved']

/**
 * The moves a comment may make, from each state. An agent claims (`working`),
 * asks, resolves, or once the comment was resolved, answers (`answered`): only
 * the reader resolves it again; one that ends its turn without either
 * stops (`stopped`). The reader stops, answers, sends again, follows up or
 * resolves it themselves.
 * @type {Readonly<Record<State, readonly State[]>>}
 */
export const TRANSITIONS = {
  open: ['working', 'stopped', 'resolved'],
  working: ['asking', 'answered', 'resolved', 'stopped'],
  asking: ['open', 'resolved'],
  answered: ['open', 'resolved'],
  stopped: ['open', 'resolved'],
  resolved: ['open'],
}

/** @typedef {'reader' | 'agent' | 'server'} Actor */

/**
 * How much work a comment needs, as the hooks' classifier sorts it before
 * its agent starts: `trivial` (copy, spacing, colour, a visible property of
 * one element), `standard` (a component's behaviour, a new element, a small
 * feature) or `hard` (several components or pages, data or API changes, or a
 * product decision). `.annotant.json`'s `models` maps each to a model.
 * @typedef {'trivial' | 'standard' | 'hard'} Complexity
 */

/** @type {readonly Complexity[]} */
export const COMPLEXITIES = ['trivial', 'standard', 'hard']

/**
 * The React component of a picked element, read on a dev server (#351):
 * `name`, the component whose code writes the element's JSX (for a library's
 * element, the project's component that uses the library); `root` when the
 * element is that component's root; `path`, the components around the element,
 * outer first, as the widget's outline showed them; `source`, the
 * project-relative `file:line` of the JSX (the file alone when its line is
 * unknown, Next.js on webpack); a root's `usedIn`, the component that uses
 * it, and `usedAt`, where; `library`, the outermost library component the
 * element is from. The server writes `source` and `usedAt` from the page's
 * positions, mapped through the scripts' source maps.
 * @typedef {object} Component
 * @property {string} name
 * @property {true} [root]
 * @property {string[]} path
 * @property {string} [source]
 * @property {string} [usedIn]
 * @property {string} [usedAt]
 * @property {string} [library]
 */

/**
 * @typedef {AreaNode & { html: string, component?: Component }} Element
 * `selector` is from `body`, unique when it was recorded; `text` and `html`
 * (the outer HTML) are whitespace-collapsed and truncated; `component` on a
 * React dev server only.
 */

/**
 * An element the reader picked in the page while writing a message of the
 * thread: found in the code as the comment's own element is, on `route`, the
 * page they were on, which may be another than the comment's.
 * @typedef {Element & { route: string }} PickedElement
 */

/**
 * An area the reader drew, or lines drawn freehand, with a reply: found as
 * the comment's own, on `route`, the page they were on.
 * @typedef {Area & { route: string }} PickedArea
 */

/** The most elements one message may hold: the one the page marks. */
export const MAX_PICKED = 1

/**
 * Where on the page a comment is.
 * @typedef {object} Anchor
 * @property {string} section The heading the quote sits under.
 * @property {string} quote The selected text; empty for a page-level comment.
 * @property {number} occurrence Which occurrence of the quote on the page.
 * @property {string} [prefix] The page's text just before the quote.
 * @property {string} [suffix] The page's text just after the quote.
 * @property {number} [occurrences] How many copies of the quote the page had.
 * @property {Element} [element] Set when the reader pointed at an element.
 * @property {Area} [area] Set when the reader drew a rectangle, or freehand,
 *   over the page.
 */

/**
 * An element a drawn area covers or crosses: no HTML, an area may hold many;
 * its text is cut to 80 characters.
 * @typedef {{ selector: string, tag: string, text: string }} AreaNode
 * @typedef {{ top: number, left: number, width: number, height: number }} Box
 * @typedef {{ width: number, height: number }} Size
 */

/**
 * The smallest element holding a drawn area: where the area's corner lies in
 * its content (scroll included), and its size then, never 0, to scale the
 * area's width with it on another viewport.
 * @typedef {AreaNode & { offset: { top: number, left: number }, size: Size }} Holder
 */

/**
 * The element a drawing is placed from: where its area's corner lies from the
 * element's corner, its scroll aside, and its size then, never 0, to scale the
 * area's left offset and width with it.
 * @typedef {AreaNode & { offset: { top: number, left: number }, size: Size }} Pin
 */

/**
 * A line the reader drew freehand: its points, `[x, y]` from its area's
 * corner, in CSS pixels, inside the area's box; 400 at most.
 * @typedef {[number, number][]} Stroke
 */

/**
 * A rectangle the reader drew, or the box of lines drawn freehand
 * (`strokes`, 40 at most, 4000 points in all; `pointsAt`, the element the
 * longest points at, under its end or next along it; `around`, the element
 * they are placed from; `pictured` when the last
 * image of the comment's first message is their picture), from the page's
 * corner, in CSS pixels, never empty. `covers` keeps at most 10 elements and
 * `crosses` 6, a drawing's those of a wider box around its lines;
 * `truncated` says the area held more.
 * @typedef {Box & {
 *   viewport: Size & { scrollX: number, scrollY: number },
 *   within?: Holder,
 *   covers: AreaNode[],
 *   crosses: AreaNode[],
 *   truncated?: true,
 *   strokes?: Stroke[],
 *   pointsAt?: AreaNode,
 *   around?: Pin,
 *   pictured?: true,
 * }} Area
 */

/**
 * @typedef {object} Option
 * @property {string} label
 * @property {string} [description]
 */

/**
 * One message of the thread; the first is the reader's comment.
 * @typedef {object} MessageV2
 * @property {string} id `m1`, `m2`… within the comment.
 * @property {'reader' | 'claude'} author
 * @property {string} body
 * @property {string} at
 * @property {string} [run] Claude only: the run that wrote it.
 * @property {boolean} [question] Claude only: a question rather than an answer.
 * @property {Option[]} [options] A question only: the answers it offers.
 * @property {boolean} [multiple] With `options`: the reader may pick several.
 * @property {string[]} [changed] Claude only: the files the run it closes
 *   changed with its file tools or deleted with `rm`, relative to the project
 *   (`../` out of it), a file outside the repository by its absolute path, a
 *   deleted folder with a `/` at its end; absent when it changed none.
 * @property {string[]} [added] With `changed`: those of them the run created.
 * @property {string[]} [deleted] With `changed`: those of them it deleted.
 * @property {Record<string, number>} [firstLines] With `changed`: the first line
 *   the run changed in each file it kept the diff of (`diffs/<id>/<run>/`),
 *   from 1, where the editor opens it; a file with no key (deleted, too
 *   large, outside the repository, no line changed) opens at line 1.
 * @property {string[]} [choices] Reader only: the options they picked.
 * @property {string[]} [images] Reader only: the images they attached, file
 *   names in `images/<comment id>/` beside the comments file (images.mjs).
 * @property {PickedElement[]} [elements] Reader only: the elements they picked
 *   in the page with it.
 * @property {PickedArea} [area] Reader only, a reply only, never with
 *   `elements`: the area they drew, or the lines, with it; `pictured` when the
 *   last image of this message is their picture.
 * @property {string} [sentAt] Reader only, on a message that opened the
 *   comment (its first, an answer, a follow-up): when the reader sent it, anew
 *   when they send it again after a stop. The hooks start or message an agent once per `id` and
 *   `sentAt`.
 * @property {string} [notifiedAt] With `sentAt`: when the server first printed
 *   its line for the hooks, which a restart keeps.
 * @property {string} [during] Reader only: sent while run `during` worked on
 *   the comment, which goes on; the hooks give it to that run's agent once its
 *   next tool ran.
 * @property {true} [queued] Reader only: added to the thread with no agent to
 *   read it (the comment was open, or the run ended before its agent read
 *   it): the next agent reads it in the thread.
 * @property {string} [readAt] With `during` or `queued`: when an agent got
 *   it, from its hooks or in the thread its claim printed.
 */

/**
 * One move of the comment, never overwritten.
 * @typedef {object} EventV2
 * @property {string} at
 * @property {State} state The state it moved to.
 * @property {Actor} by
 * @property {string} [run] The run it belongs to: started by `working`.
 * @property {string} [agent] `working` only: the Claude Code agent that
 *   claimed it (`main` for a session's main loop), when the hooks ran.
 * @property {string} [model] `working` only: the model its agent runs on, as
 *   Claude Code resolved it (`claude-haiku-5-5`), when the hooks ran.
 * @property {Complexity} [complexity] `working` only: how the hooks'
 *   classifier sorted the comment, which picked `model`.
 * @property {GitPlace} [git] `working` only: where the project was in git when
 *   the agent claimed it; none outside a git repository.
 */

/**
 * Where a project is in git: its branch, or `commit` (short) on a detached
 * HEAD, and `worktree`, the folder of its checkout, when it is not the
 * repository's main one.
 * @typedef {object} GitPlace
 * @property {string} [branch]
 * @property {string} [commit]
 * @property {string} [worktree]
 */

/**
 * Where a run wrote: recorded by the hooks at its first file of the
 * repository written or deleted, in a git repository only. `switched`: a later write of
 * the run found the project elsewhere (the last other place: a write back
 * where it first wrote records nothing).
 * @typedef {GitPlace & { run: string, at: string, switched?: GitPlace }} Write
 */

/**
 * What a stopped run had done.
 * @typedef {object} Cancellation
 * @property {string} at
 * @property {string[]} changed The files it had changed, as a message's `changed` names them.
 * @property {number} steps
 * @property {string} [run]
 */

/**
 * @typedef {object} CommentV2
 * @property {string} id
 * @property {string} route `*` for the whole app.
 * @property {string} [url]
 * @property {Anchor} anchor
 * @property {State} state Always the last event's.
 * @property {string} createdAt The reader's comment's time: lists sort by it.
 * @property {MessageV2[]} messages The whole thread, the reader's comment first.
 * @property {EventV2[]} events
 * @property {Cancellation} [cancellation] The last stopped run.
 * @property {Write[]} [writes] Where each run that changed files wrote them.
 */

/**
 * One line of a comment's step files (`<id>.jsonl`, `<id>.history.jsonl`),
 * never in the comments file. A tool writes one when it starts and one when it
 * ends or fails, with the same `id`: readers merge them into one step.
 * @typedef {object} Step
 * @property {number} at Milliseconds since the epoch.
 * @property {string} kind `start`, `read`, `edit`, `write`, `multiedit`,
 *   `delete`, `bash`, `search`, `web`, `mcp`, `skill`, `tool`, `thinking` or
 *   `message`.
 * @property {string} label Empty for thinking the API redacted.
 * @property {string} [external] A file tool's or a `delete`, on a file outside
 *   the repository: its absolute path, `label` holding only its name.
 * @property {true} [created] `write` only: the file did not exist before.
 * @property {true} [folder] `delete` only: the path was a folder.
 * @property {{ path: string, folder?: true }[]} [removing] `bash` only, as it
 *   starts: what it names to delete that is there, absolute; those gone once
 *   it ended are recorded as `delete` steps.
 * @property {string} [id] Tools only: Claude Code's tool_use_id.
 * @property {'running' | 'done' | 'failed'} [state] Tools only.
 * @property {string} [error] Why it failed.
 * @property {string} [run] The run it belongs to.
 * @property {string} [agent] The Claude Code agent that called the tool.
 * @property {string} [model] `start` only: the model the agent runs on.
 * @property {Complexity} [complexity] `start` only: the classifier's label.
 */

/**
 * @typedef {object} CommentsFile
 * @property {typeof FORMAT_VERSION} version
 * @property {CommentV2[]} comments
 */

/** A comments file this code does not read: nothing in it is touched. */
export class FormatError extends Error {}

/**
 * The comments file's content, or a FormatError saying what to do.
 * @param {string} text
 * @param {string} [file] Named in the message.
 * @returns {CommentsFile}
 */
export function parseFile(text, file = '.annotant/comments.json') {
  const data = JSON.parse(text)
  if (Array.isArray(data)) {
    throw new FormatError(`old comments format: delete ${file}`)
  }
  if (data?.version !== FORMAT_VERSION || !Array.isArray(data.comments)) {
    throw new FormatError(
      `unknown comments format (version ${JSON.stringify(data?.version)}): ` +
        `this Annotant reads version ${FORMAT_VERSION}`,
    )
  }
  return data
}

/**
 * @param {State} from
 * @param {State} to
 */
export const canMove = (from, to) => TRANSITIONS[from]?.includes(to) ?? false

/**
 * The next id of the sequence `prefix`1, `prefix`2… after those in `ids`.
 * @param {string} prefix
 * @param {(string | undefined)[]} ids
 */
function nextId(prefix, ids) {
  const used = ids.map((id) =>
    id?.startsWith(prefix) ? Number(id.slice(prefix.length)) || 0 : 0,
  )
  return `${prefix}${Math.max(0, ...used) + 1}`
}

/** @param {Pick<CommentV2, 'messages'>} comment */
export const nextMessageId = (comment) =>
  nextId(
    'm',
    comment.messages.map((message) => message.id),
  )

/**
 * The reader's message the comment is open for, the one its line hands over:
 * their latest, unless added while it was open or worked on (`during`,
 * `queued`) and not sent on since (`sentAt`).
 * @param {Pick<CommentV2, 'messages'>} comment
 */
export const openingOf = (comment) =>
  comment.messages.findLast(
    (message) =>
      message.author === 'reader' &&
      (!!message.sentAt || (!message.during && !message.queued)),
  )

/**
 * The reader's messages added while run `run` worked that its agent has not
 * read yet.
 * @param {Pick<CommentV2, 'messages'>} comment
 * @param {string} run
 */
export const unreadDuring = (comment, run) =>
  comment.messages.filter(
    (message) => message.author === 'reader' && message.during === run && !message.readAt,
  )

/**
 * What the hooks key a hand-over on: the message and when it was sent, its
 * `at` for a message written before `sentAt` was.
 * @param {MessageV2} message
 */
export const sentKey = (message) => `${message.id}@${message.sentAt ?? message.at}`

/** A new run starts with each claim. @param {Pick<CommentV2, 'events'>} comment */
export const nextRunId = (comment) =>
  nextId(
    'r',
    comment.events.map((event) => event.run),
  )

/**
 * Resolved once already: Claude's later answers wait on the reader, and the
 * page no longer marks the anchor.
 * @param {Pick<CommentV2, 'events'>} comment
 */
export const wasResolved = (comment) =>
  comment.events.some((event) => event.state === 'resolved')

/** The run in progress: the one the last event belongs to, while working. */
export const currentRun = (/** @type {Pick<CommentV2, 'state' | 'events'>} */ comment) =>
  comment.state === 'working' ? comment.events.at(-1)?.run : undefined
