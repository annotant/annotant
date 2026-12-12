# Changelog

Notable changes to Annotant (Code Buddy until its rename). The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org). Users receive a change when it is
released to the `stable` branch.

## Unreleased

## 0.8.0 - 2026-12-10

### Added

- **See which React component you point at, and climb to it.** On a React dev
  server, the outline's label shows the path of components to the element
  (`CartPage › Card › p`), read from the page with no build change; a
  library's components show as one (`Switch`). Hovering a component of the
  path highlights what it renders; a click makes it the target, held while
  the pointer stays inside, and a click inside or Enter picks it. The comment
  then carries the component and its file and line in the project
  (`src/cart/CartSummary.tsx:7`), shown in the element's chip, and the agent
  opens that file first. The server finds them through the page's source
  maps, read only from the page's own origin or from the project's folder.
  (#351)

## 0.7.0 - 2026-12-06

### Changed

- **The sign that an agent is at work sits right above the message box.** Its
  current step left the thread, where the list of changed files pushed it out
  of view, for a strip above the box that a sheen crosses while the run goes
  on: it stays in place whatever the thread's scroll and goes when the run
  ends. It is still with `prefers-reduced-motion`, and screen readers hear
  that Claude works, then a step that failed, not every step. A square button
  at the strip's end stops the run, in place of **Cancel** under the thread,
  and a comment waiting for an agent shows in the same strip. **Cancel** stays
  under the thread for an open comment that no session watches. (#339)

### Fixed

- **No more "session.append hook was skipped" notice** on a machine with
  managed settings: Annotant reads only its agents' responses, not the rows
  Claude Code's security default keeps away from installed plugins.

- **The message box keeps the focus and the caret through the page's reload.**
  The dev server reloads the page on an agent's edit: the comment or the reply
  being written came back, the reply without the focus and the comment without
  its caret: the next keys went to the page, or to the end of the text. The
  box that had the focus now takes it back, its caret or its selection where
  it was; a box that did not have it no longer takes it, and the focus the app
  took meanwhile stays the app's. (#337)

## 0.6.1 - 2026-11-05

### Fixed

- **Selecting text no longer throws away the comment being written.** The
  selection's **Comment** button now quotes the selection in the draft, which
  keeps its message and images, and **All comments** stays off while the
  draft holds something. (#315)
- **A reply being written survives the page's reload.** The dev server
  reloads the page on an agent's edit, just when one replies: each thread now
  keeps its own unsent reply, and a stopped thread its edited comment, through
  the reload. (#318)
- **A message sent while Claude works is read before it asks.** A message
  that reached the thread after the agent's last step, just before it asked
  a question, stayed unread under the question until the reader answered.
  The agent now gets it instead, and asks only if it still needs to. (#312)

### Security

- **A comment's page stays on the app, without its sign-in tokens.** A page
  link that would leave the app's origin (a hand-edited `//elsewhere.com`) is
  no longer followed, and a new comment's page drops the query's
  secret-looking parameters (`code`, `token`, `oobCode`, `ticket`…, and
  OAuth's `state` with them). (#322)

## 0.6.0 - 2026-11-05

### Added

- **Know when a new version is out.** A dot on the widget's menu (`⋯`) says a
  newer Annotant is released; the menu links to its notes, with the command
  that gets it. The server asks GitHub at most once a day;
  `ANNOTANT_UPDATE_CHECK=0` turns it off.
- **Choose the model in the settings.** The settings dialog's Model section
  shows how each comment's model is picked and changes it: Auto, where the
  classifier's label picks a model for each label, or Fixed, one model for
  every comment, without the classifier (`"models": "opus"`). Each model
  comes with its effort (`low` to `max`, or the model's own), written
  `{ "model": "opus", "effort": "high" }`. The next
  comment's agent starts on it without restarting the watch; a `models`
  written by hand that the dialog cannot show is kept, and shown as written.
  (#305)

### Changed

- **A closed panel leaves the page clean.** While the panel is closed, the
  widget draws none of its marks: no bubble, element frame, area or drawing.
  They come back as it opens; what you pick or draw from the strip still
  shows. (#313)
- **Standard comments run on Sonnet.** Without `models` in `.annotant.json`,
  a comment the classifier sorts `standard` now starts on Sonnet instead of
  the session's model: the settings' Auto mode maps each label to Haiku,
  Sonnet or Opus. `"models": { "trivial": "haiku", "standard": "inherit", "hard": "opus" }`
  keeps the old behaviour; the settings dialog then shows it as written by
  hand, to change in the file. (#305)
- **`/annotant:annotant update` finds what drifted.** Beyond the config's
  `version`, it checks that the loader is still in the files `.annotant.json`
  lists, that it asks the server's port and that it keeps its
  `data-annotant-loader` marker, then fixes what is off.
- **A mark goes once Claude has made the change.** The page stops marking
  what a message pointed at (an element, a text, an area or a drawing) as
  soon as Claude answers it with files changed, without waiting for you to
  resolve the thread. A question, an answer that changed nothing or a
  stopped run keeps it. (#301)
- **See the files a run changes while it works.** Under its current step,
  the thread lists the files the run has changed so far, as under an answer,
  and the list grows as it writes; once it answers, they move under its
  message. A file's counts and diff load again each time the run writes.
- **The branch alone.** The panel's foot, and where a run changed files,
  name the branch (or commit) only; the worktree's path shows on hover. A run that moved to
  another worktree on the same branch still says so. (#303)

### Fixed

- **A drawing hides under what opens over it.** While a modal, a drawer or
  a sticky header lies over what you drew on, the drawing's lines no longer
  stay on top of it; they come back once it closes. A drawing made on the
  modal itself still shows. (#294)

### Security

- **The server answers only requests for this machine.** A request whose
  `Host` is not `localhost`, `127.0.0.1` or `[::1]` with the server's port
  is now refused (421), as a page of another site could otherwise reach it
  under a name it points at this machine. (#323)

## 0.5.0 - 2026-11-03

https://github.com/user-attachments/assets/e60cafed-0576-4b2a-9231-3501bceba75a

### Added

- **See what each run changed.** Under Claude's answer or question, the
  thread lists the files that run edited, wrote or deleted (with `rm`), those
  out of your project marked _external_; several fold into a count that opens
  on a click. A run that changed nothing shows nothing. Each file says how
  many lines the run added (green) and removed (red); a click on it shows
  that run's own diff of it, with line numbers: the file before the run's
  first write and after its last, not what you or another agent changed in it
  before or after the run. A file over 256 KB, not text, or outside the
  repository, shows none. Beside it, a button copies its path (in the
  project, or whole out of the repository), and _Open_ opens it, unless it
  was deleted, at the first line the run changed, in VS Code or the editor
  `editor` names in `.annotant.json`. (#220, #221)
- **Highlighted code.** The diff of a TypeScript, JavaScript (JSX included)
  or JSON file, and a code block of Claude's whose fence says `ts`, `tsx`,
  `js`, `jsx` or `json`, colour their keywords, strings, numbers, comments,
  JSX tags and attributes, and JSON keys, in the light and dark themes. Other
  languages stay plain text. (#291)
- **The widget shows where the agents write.** The panel's foot names the git
  branch your project is on (its short commit on a detached HEAD), and its
  worktree's folder when it is not the main checkout (the full path on
  hover), in amber on the default branch. Under each answer (and under a run
  at work, or stopped), the thread names the branch its run changed files on,
  recorded at its first file written or deleted, so a later branch switch or
  a reload keeps it; a run that started on one branch (or commit) and wrote
  on another, or switched between two writes, is flagged. Nothing shows
  outside a git repository. (#238)
- **Write to Claude while it works.** The message box stays while a comment
  waits for an agent or one works on it: a detail you add reaches the agent
  at work after its next step, and shows faded until then. One it never got,
  as it was already answering, comes after the answer and opens the comment
  again as a follow-up. (#250)
- **Instructions for the agents, from the widget.** _Settings_, in the
  panel's menu, opens the project's instructions for every comment's
  agent (`instructions` in `.annotant.json`), such as "we use Tailwind, never
  inline styles" or "copy is in Canadian French". Agents follow them after
  their own rules, which they cannot override. Saving writes them to
  `.annotant.json` at once, and Claude Code says so with the start of the new
  text: the next comments' agents follow them; those already working, and a
  follow-up to their comment, keep the ones they had. (#224)
- **The widget on the left.** _Move to the left_, in the panel's menu,
  puts the panel (floating or docked) and the strip of tools on the left of
  the page, out of the way of an app's own controls on the right; _Move to the
  right_ brings them back. A strip moved by hand goes to the same place on the
  other side. The side holds for every tab of the app and the next sessions.
  (#290)

### Changed

- **A lighter panel header.** It keeps the buttons used most: _All
  comments_, _New comment_ and _Close_. A menu (`⋯`) holds the others:
  _Settings_, the side, and widening or narrowing the panel. (#290)

### Security

- **Agents edit only under `editable`.** When `.annotant.json` lists
  `editable`, a hook now refuses an Edit, Write, MultiEdit or NotebookEdit of
  a comment's agent outside those paths (a folder above the project such as
  `../api` included), links followed as the system follows them, and tells
  the agent to ask in the thread when the change needs another one. An
  `editable` that is not a list of paths refuses every write, and
  `.annotant.json` and the comments file are never written. Before, only
  the agent's instructions kept it there. Writes from Bash are refused
  separately, as before. (#201)

## 0.4.0 - 2026-10-30

https://github.com/user-attachments/assets/1e8ce2cd-3a6f-44b2-8a7c-18818ec846c1

### Added

- **The widget follows your app's light and dark theme.** It has a dark
  palette, and switches with your app's toggle at once. `init` finds how your
  app switches (Tailwind, `next-themes`, Mantine, Chakra, a `.dark` class or a
  `data-theme` attribute, the OS setting) and writes it as `theme` in
  `.annotant.json`; `update` adds it to an older install. Without it, the
  widget turns dark on a dark page. (#227)
- **The tools tell you when a thread needs you.** While Claude waits on you
  in a thread, on any page, a yellow count shows on the corner of
  **Comments**, in the closed tools. Comments then opens every comment
  filtered to _Needs you_, a new filter next to _All_, _Open_ and _Resolved_,
  or the thread itself when only one waits. On the page, that thread's bubble
  shows an orange **?**. (#240, #261)
- **A thread links what its messages cite.** URLs, and the issues of your
  project (`#12`, `owner/repo#12`, `GH-12`, GitLab's `!12`) when its `origin`
  remote is on GitHub or GitLab, are links that open in a new tab. (#249)
- **Claude's answers are formatted.** Its answers and questions show `code`,
  **bold**, *italic*, links, lists and code blocks; headings, tables, images
  and HTML show as their text. Your own messages stay as you typed them, and
  the agents are told which Markdown they may use. (#268)

### Changed

- **The threads that need you come first.** The page's list and the list of
  every comment show the threads where Claude waits on you first, then the
  others, each newest first; the next and previous shortcuts follow the same
  order. Once you answer, the thread goes back to its place by date. (#259)
- **One target per message, and as many images as you like.** Above the
  text, the message box offers _Point at: Element · Area · Drawing_, then
  shows the target's card with _Repick_, _Reframe_ or _Redraw_ and ✕; picking
  another replaces it. A reply may now be about an area or a drawing too, and
  each message in a thread shows its own target, outlined on the page while
  hovered. With no target, _Only on_ sets a new comment's scope. Images are
  no longer capped at 4: an image button sits in the text field, 5 MB each
  and 32 MB per message. (#260)
- **Comments ends the strip of tools, and starts a comment.** The strip reads
  grip, _Draw area_, _Draw_, _Point at element_, then **Comments** after a
  rule: a blue button that replaces the _Comment_ button. It opens the panel
  on a new comment about the page, its message box focused, or on the comment
  you were writing; nothing is saved before its first message. While a thread
  needs you, it opens that thread, or the _Needs you_ list. A tool in
  progress keeps its icon next to its _Cancel_, and hovering the grip rings
  the whole strip. (#261, #264)
- **The comment cards say how long ago.** A card shows _now_, _5 min ago_,
  _yesterday_ or _2 days ago_ in your languages, moving on while the panel is
  open, and from a week on the date alone; the full date and time is in its
  tooltip. The times in a thread are unchanged. (#270)

### Fixed

- **A drawing leaves the page once what you drew it on is gone.** When none
  of the elements a drawing covers or points at is on the page any more, its
  lines no longer circle whatever took their place; its chip in the thread
  still shows it. (#239)
- **A drawing stays on what you drew it over when the page narrows.** Resizing
  the docked panel or the window no longer shifts and stretches a drawing over
  content of a fixed width, such as a dropdown list: it follows the element it
  was drawn over, at that element's width, and still narrows with text that
  wraps. (#242)
- **An area drawn on an overlay records the overlay.** A rectangle or a
  drawing over a modal, a drawer or a dropdown highlights, and sends Claude,
  the overlay's elements, not those of the page hidden under it, wherever the
  overlay is in the DOM and even when it is smaller than the area. (#248)
- **A drawing's picture shows only what you saw.** The picture Claude gets
  stays within the window, and paints the page in its stacking order (a modal
  over what it covers, a dropdown over a footer), each part cut by the boxes
  it scrolls in, as on screen. Black text shows in it again. (#241)
- **The waiting messages read in full.** While a comment waits for its agent,
  its message wraps onto two lines, the spinner beside the first, instead of
  being cut after one: _No agent has started. Check the Claude Code session
  watching._ no longer loses what to do. (#271)

### Security

- **Each release carries its signed provenance.** Next to the plugin archive,
  `annotant-x.y.z.intoto.jsonl` holds the attestation the Release workflow
  signed, so `gh attestation verify --bundle` checks the archive without
  fetching the attestation from GitHub. (#246)

## 0.3.0 - 2026-10-29

### Added

- **The closed widget's strip of tools moves.** Drag it by its grip, or move
  it with the arrow keys (Shift for bigger steps), where it covers nothing of
  the page; a double-click on the grip puts it back in the bottom right
  corner. It stays fully on screen, even after the window is resized. (#236)

### Changed

- **The layout holds for every tab.** Where the strip of tools is, whether
  the panel floats or is docked and its width are kept for every tab of the
  app and the next sessions, not only the tab they were chosen in. (#217)
- **Dates follow the reader's preferred languages.** The dates in the
  threads and the list of comments use the first of the browser's preferred
  languages, not the language of its interface: French first shows
  `28/10/2026 23:37` in an English Chrome. (#218)
- **A message's date shows when it is clicked.** A thread no longer puts a
  date under every message: clicking a message, or Enter or Space on it,
  shows or hides its date, each message on its own, and screen readers still
  read them all. The list of comments keeps its dates. (#233)

## 0.2.2 - 2026-10-29

### Changed

- **Agents answer in the reader's language.** A comment's agent writes its
  answer and its questions in the language of the reader's last message.
  Its instructions no longer assume Playwright or components: it looks at an
  unclear element with a browser tool when it has one, and asks in the thread
  otherwise. (#223)

### Fixed

- **The panel no longer slides in again after an agent's edit.** When the
  dev server reloads the page, a panel left open shows up in place, without
  its opening animation. Opening it by hand still slides it in. (#214)
- **A drawn area greys out once its agent changes the code.** An area or a
  freehand drawing stays where the content was when the reader drew it; once
  the agent at work has written a file, the page under it may have changed.
  The mark now greys out, without its rainbow, until the comment is resolved
  or the run ends; it still opens the thread. A stopped comment whose agent
  had written files stays grey. (#215)

## 0.2.1 - 2026-10-28

### Fixed

- **A notification when agent teams drop the agents' hooks.** With Claude
  Code's agent teams on (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` at `1`), each
  comment's agent starts as a teammate, and Claude Code keeps none of the
  hooks its type sets: no file locks, no tool steps under the comment, and
  no warning. The hook log now notes it for each agent, and a notification,
  once a session, names the setting to put at `0` in `~/.claude/settings.json`.
  The README's new _Known issues_ section explains it. (#202)

## 0.2.0 - 2026-10-23

### Added

- **A website**, at <https://annotant.keveun.net/>: a landing page
  and the docs, built from the README and `docs/` whenever they change on `main`.
  (#182)

- **Keyboard shortcuts in the widget.** ⌘⇧ on macOS, Ctrl+Shift elsewhere:
  `,` comments on the selected text (or the page), `.` points at an element,
  `Enter` opens or closes the panel, `↓`/`↑` go through the page's comments.
  While pointing, the arrow keys move the outline and Enter picks. `?` in the
  panel lists them; the buttons' tooltips name them, as the reader's keyboard
  types them where the browser says (`;` for `,` on AZERTY, in Chromium). The page's own fields
  keep their keys, and a message box its arrows. (#47)
- **`/code-buddy status`.** For each project watched, the server's state and
  address or why it stopped, the agents at work (comment, agent, model, for
  how long), the comments waiting for a free agent in order, and the server's
  last error line. The skill asks the same through its tool, and the status
  line counts the comments waiting. (#131)

- **Draw freehand on the page** (_Draw_, or _Draw on the page_ in a
  page-level comment): arrows, circles, a sketch, with the mouse, a pen or a
  finger, with _Undo_ and _Clear_. The drawing is an area, the box of its
  lines: it stays drawn while the comment is written, its lines in the
  rainbow until Claude resolves the thread, and its chip
  (`2 lines · points at <h3> Pricing`) shows it again or scrolls to it.
  Claude gets the area's fields, the elements around the lines and not only
  in their box, so what an arrow points at past its tip is in; the lines
  (`anchor.area.strokes`, `strokes=2` on the hooks' line); the element the
  longest points at (`anchor.area.pointsAt`, `points-at=`), under its end or,
  when it ends in a gap, the next one along it, never a container the whole
  drawing is in; and a picture of them over the page, its colours and text
  where they are, attached to the reader's comment. (#38, #158, #160)

- **An element picked in a message.** Every message box, a new comment's or a
  reply's, has a button that starts the element picker while the panel stays
  open: the element picked shows as a chip above the text and goes with the
  message, alone or with words; one per message, another picked takes its
  place. Its bubble shows it; the chip outlines the element when hovered, and
  scrolls to it and flashes it when clicked, on its own page. The agent reads
  its selector, text, HTML and page. (#36)
- **Images in a comment.** Paste an image (Cmd/Ctrl+V) or drop one in the
  message box, of a new comment or a reply: it shows as a thumbnail, goes
  with the message and shows in its bubble; an image alone is a message too.
  Up to 4 per message, PNG, JPEG, GIF or WebP, 5 MB each: a request may now
  hold them on top of its 100,000 characters of text. The server keeps them
  beside the comments file (`.code-buddy/images/<id>/`), deleted with the
  comment, and the comment's agent opens them with Read.
- **Each comment gets a model that fits it.** Before a comment's agent
  starts, the hooks ask Claude Code's small fast model to sort the comment:
  `trivial` (copy, spacing, colour, one element), `standard` (a component's
  behaviour, a new element, a small feature) or `hard` (several components or
  pages, data or API changes, a product decision). `models` in
  `.code-buddy.json` maps each label to a model, by default
  `{ "trivial": "haiku", "standard": "inherit", "hard": "opus" }`; `inherit`
  keeps the managing session's model, and `{ "trivial": "inherit" }` turns
  routing off. A failed classifier never holds a comment back: its agent
  starts on the session's model. A comment of images alone, which the
  classifier cannot read, starts on the session's model at a medium effort,
  unlabelled, routing on or off. A follow-up keeps the thread's model.
- **The widget names the model.** A thread and its line in the list show the
  model its agent works on and the classifier's label ("haiku · trivial"),
  and its Started step says "Started on haiku". The comments file records
  them on the run's `working` event (`model`, `complexity`).
- **The widget says when Claude is busy.** A comment the managing session has
  had for 15 seconds without an agent claiming it now reads "Claude has your
  comment but is busy…" instead of "Waiting for Claude…": that session only
  hears of a comment between two of its turns. `/code-buddy:code-buddy` now
  tells you to keep its session for Code Buddy and work in another one.
- **The widget says where a new comment stands.** "Waiting for Claude…" is
  gone: a comment reads "Sent…" until the server hands it over to the managing
  session, "Claude has your comment, an agent is starting…" once it has, and
  "No agent has started. Is the /code-buddy session busy?" when no agent has
  claimed it a minute later. The reader's reply in the thread (an answer or
  a follow-up) says "Claude has your reply, an agent is picking it up…"
  instead: the manager hands it to the thread's agent when it still has one.
  The debug panel marks each hand-over and how long the claim took after it.
- **Draw an area on the page** (_Draw area_, or _Draw an area_ in a page-level
  comment) when the feedback is about a part of the page no single element
  holds. The page dims around the rectangle, the elements it covers are
  outlined as it grows, and scrolling the page stretches it. It stays outlined
  while the comment is written, turns into a rainbow frame with a bubble until
  Claude resolves the thread, and its chip in the thread shows it again (hover)
  or scrolls to it (click). Claude gets its box, the window size and scroll,
  the element it lies in, the elements it covers and those it cuts through,
  down to the innermost (the two buttons around a gap); the area is kept relative to that
  element, so it is found again on another window size.
- **The hook log**, to check what the plugin's hooks do in a real session:
  `/code-buddy-debug on` turns it on in every session, `tail -f
  ~/.cache/code-buddy/hook.log` follows it, `/code-buddy-debug` shows its last
  lines. See [Troubleshooting](README.md#troubleshooting).
- **A debug panel in the widget**, for contributors: in the dev build that
  `/playground` uses (`npm run build:dev`), the wrench in the panel's header or
  Alt+Shift+D shows each comment as the widget holds it, its conversation in
  order, every tool call of every run, and its raw JSON, live. The released
  widget does not contain it, and keeps no steps once a run ends.
- The debug panel shows what each agent was told: the lines the server
  printed for the managing session, and on each agent's first run its
  instructions and its first message, exactly as it was sent.

- Claude can ask the reader a question in the thread (`ask.mjs`) instead of
  guessing; the comment waits on the reader's answer.
- A question can offer choices (`ask.mjs --option "<label>: <description>"`,
  `--multiple` to allow several): the thread shows one button per option, the
  reader can still answer in their own words, and the thread keeps what they
  chose. An agent working on a comment that calls `AskUserQuestion`, which
  only reaches the manager's terminal, is told to ask in the thread instead.

- A bubble above the start of each open comment's text, where its *Comment*
  button was: clicking it opens the comment's thread. While a comment on a
  text is being written, the text stays highlighted on the page.

- The widget shows what the agent is doing now ("Reading `App.tsx`…",
  "Thinking…") and a fuller trail: tools as they start, end or fail, the
  agent's messages, and its thinking (a summary when Claude Code provides one).

### Changed

- **Breaking: Code Buddy is now Annotant.** The plugin is
  `annotant@annotant`, from the `annotant/annotant` marketplace
  (`claude plugin marketplace add annotant/annotant#stable`); the commands
  are `/annotant`, `/annotant:annotant` and `/annotant-debug`; a project's
  config and comments are `.annotant.json` and `.annotant/`; the environment
  variables are `ANNOTANT_*`, and the hook log lives in
  `~/.cache/annotant/`. `/annotant:annotant update` moves a project installed
  as Code Buddy (its config, comments, loader marker and `.gitignore` entry);
  uninstall the `code-buddy` plugin and its marketplace by hand.

- **The README's Install section is four numbered steps**, from the
  requirements to a first comment, then the commands, updating and
  uninstalling; Troubleshooting says what to check when the widget does not
  show. `init` now ends by suggesting `/code-buddy` and where the widget
  appears. (#181)
- **The tools take a small strip of icons, not four buttons.** While the
  panel is closed, Comment, Draw area, Draw and Point at element are icons in
  the bottom right corner, their names and shortcuts in the tooltips; a tool
  in progress shows its Cancel there. (#179)
- **Point at element starts a comment about the page, the element in its
  message box.** The element is no longer the comment's anchor: it goes with
  the message, as an image does. The page still marks it until the thread is first resolved; a reply that picks an
  element afterwards moves the mark to it, in place of the comment's text,
  area or element. (#36)
- **Breaking: comments no longer wait on a managing session.** `/code-buddy`
  is now a command of the plugin's hooks: it starts the server for the
  session's life, and every comment starts its agent at once, in the
  background, with no model turn, even while Claude answers something else in
  the same session. No session needs keeping for Code Buddy any more.
  Follow-ups and edits go to the comment's agent, a stopped comment stops it,
  three run at a time; an agent's one-line answer shows in the transcript, its
  question as a notification too. `/code-buddy stop` ends the watch;
  `/code-buddy:code-buddy` without a mode starts it through the skill, whose
  dispatch instructions are gone. A busy comment now reads "waiting for a
  free agent". (#103)
- **A comment's agent reads only its comment.** `claim.mjs` prints the
  comment's thread as JSON, capped to the reader's comment and the 19 latest
  messages, and the agent is told never to open the comments file, with every
  other thread in it: fewer tokens, and no feedback that is not its own. (#123)
- **The reader's words and the page's text reach agents fenced as data.**
  The thread `claim.mjs` prints and the server line in an agent's prompt, its
  follow-ups and edits sit behind a header naming a marker made for them, on
  each line: text the app renders, or a comment, cannot pass for instructions
  to the agent, nor widen its task beyond `editable`. (#124)
- **Changes show in the widget at once.** The server watches the comments
  file's and the step files' folders, and pushes each change to the widget on
  `GET /api/events` (server-sent events): a new step, state or answer shows in
  well under a second, and the widget sends no request while nothing changes,
  instead of asking every 3 seconds. A slow re-read stays behind both, for a
  dropped stream or a mount whose writes the watches miss.
- **A new comment's agent starts sooner.** Its steps and rules now ship as a
  plugin agent, `code-buddy:worker` (`agents/worker.md`), which reads
  `.code-buddy.json` itself: the managing session passes it the comment id,
  the server line and two paths instead of writing a ~2,500-character prompt
  for every new agent.
- **A new comments file format (version 2).** `.code-buddy/comments.json` is
  now `{ "version": 2, "comments": [...] }`: each comment has an explicit
  `state` (`open`, `working`, `asking`, `answered`, `stopped`, `resolved`) and an `events`
  log of every move, never overwritten; `messages` holds the whole thread, the
  reader's comment first, each message with an `id`, and each of Claude's with
  the `run` (`r1`, `r2`…) that wrote it, as the agent's steps are; the anchor
  is grouped under `anchor`. A move outside the state graph is refused, and the
  widget shows why. Nothing is converted: **delete an existing
  `.code-buddy/comments.json`** before updating; the server refuses the old
  format (`COMMENTS_REFUSED`) and says so.
- The debug panel's timeline shows every move of a comment (a thread that
  asked twice shows two `asking`), and a run's id shows that run alone.
- **Only the reader closes a thread they followed up on.** Claude's first
  answer resolves a comment; once resolved, its answers to later follow-ups
  leave it `answered` (the server prints `ANSWERED`), and the reader follows
  up again or resolves it.
- **The page stops marking a comment once it is first resolved**: a
  follow-up, often about something else, no longer brings back its outline
  or its rainbow.

- **The page shows where each comment stands.** Blue while the reader picks
  an element or text, and while the comment on it is written (the picked
  element stays outlined); a rainbow while its thread is open, turning around
  an element, flowing behind a text; nothing once it is resolved. The red
  outline and orange highlight of the active comment are gone. The number on
  an element is now a bubble, as on a text, and opens its thread; a text's
  bubble sits closer to it.
- **Code Buddy now needs Claude Code 2.1.287 or later.** Its hooks are a
  Claude Code mod, loaded once per session: they start no process per tool
  call, where the shell hooks started Node twice for each tool call of an
  agent working on a comment. On an older Claude Code, `/code-buddy:code-buddy`
  says so and does not start (the server prints `HOOKS_MISSING`).
- The file locks live in the session, as the agents do: `lock.mjs` is gone.
  An agent waits up to 6 seconds for a file another comment's agent holds,
  then releases its locks and retries, as before.
- **An agent starts once per message the reader sends.** The comments file
  dates each message that opens a comment (`sentAt`) and its hand-over to
  the hooks (`notifiedAt`), and the server's line names it: a server restart
  or a reload no longer starts a second agent on the same message, and
  "Sent…" no longer resets on a restart. A re-send is a message of its own.
  (#127)

### Fixed

- **An agent claims its comment by the comment's id.** The marker that
  fences the reader's line in an agent's prompt was `an-…`, the shape of an
  agent's name, and an agent took it for the comment's id: its claim failed
  and the comment stayed open with nothing shown. The marker is now
  `reader-…`, and an agent that ends its turn without claiming its new
  comment gets it again, once, by its id; a second miss tells the person.
  (#190)

- The panel's footer shows the ant, Annotant's mascot, instead of Code
  Buddy's caterpillar: at rest, and looking up while agents work. (#193)
- **A comment in progress survives a reload of the page**, as the app's dev
  server reloads it after another comment's agent edits it: the draft (what
  the reader wrote, its area, drawing or selected text, its elements, and its
  images when the tab has room for them) comes back once what it is on is on
  the page again, and so does the tool in use (an area being drawn, a drawing
  with its lines so far, an element being pointed at). A draft whose selected
  text or area is gone comes back as a comment on the page, with what the
  reader wrote. (#191)
- **A comment its agent leaves unfinished no longer shows an agent at work
  for good.** An agent that ends its turn without answering or asking stops
  its comment: the thread says "Claude stopped without finishing", with what
  it had changed, and the reader sends it again. (#171)
- An element chip that opened a page the app then redirected (a trailing
  slash, a basename, a locale) left its jump pending: a later visit to that
  page scrolled to the element and flashed it, out of nowhere. The jump is now
  only for the page that loads right after the click. (#71)
- The panel left the keyboard's focus where it was: a thread opened from a
  bubble kept it on the page, and closing the panel dropped it on the page's
  body. Escape did not close it, and screen readers had no name for it.
  Opening a thread from a bubble now focuses the panel's heading, closing it
  gives the focus back to what opened it (or the dock), Escape closes it once
  the message box and the element picker have had theirs, and the panel is
  named Code Buddy. A message box with text keeps Escape for itself; an empty
  one goes back to the list. (#68)
- The status filter of All comments had no name for screen readers, and each
  of its radios was a Tab stop the arrow keys did nothing in. It is now named
  Filter by status, one Tab stop, and the arrow keys, Home and End move
  through it. (#79)
- Options ticked under a multiple-choice question, but not sent, stayed
  ticked once the thread left the question another way (resolved, stopped):
  Claude's next question in the thread showed an option of the same label
  ticked, and sent it. Each question now starts with none ticked. (#73)
- Comment marks stayed where the text was before the docked panel squeezed
  the page, or before an image or a font moved it, until the next scroll or
  poll. They now follow their text whenever the layout changes. (#62)
- A panel width saved in a wider window came back as is after a reload: the
  docked panel and the page's margin overflowed the window. The panel now
  fits a narrower window, and gets its width back once the window is wide
  again. (#70)
- Screen readers never announced the widget's toasts ("Request failed",
  "Comment saved"). They now appear in live regions that are always present:
  information is polite, and errors interrupt as alerts. (#67)
- The panel's muted text (labels, times, quotes), its red notices and the
  composer's placeholder fell below the 4.5:1 contrast WCAG AA asks of text.
  Its muted and red colors are darker, and the placeholders use the muted
  one. (#69)
- A comment on a text the page shows several times (the third "Add to cart")
  moved to its first copy once its own was rewritten or removed. A quote now
  keeps the text around it and how many copies the page had: it is found on
  the copy that text still surrounds, or at its place while the page has as
  many copies, and is otherwise shown as detached, never on another copy.
  (#61)
- Comment cards and the element and area chips could only be used with the
  mouse. Tab now stops on each of them, Enter or Space opens the thread or
  centres the page on the element, and a focused chip outlines it as a hovered
  one does. A thread opened from the keyboard takes the focus. (#66)
- A comment kept the page's secrets: its url held the query and the hash,
  where a sign-in leaves its token (`#access_token=…`, `?token=…`), and its
  element's html a hidden field's value (a CSRF token). The url now has no
  hash or credentials and its secret-looking parameters are redacted, in its
  query or its path; the
  html loses its `value`, `content` and secret-looking attributes, and its
  links (`srcset` and `data-*` ones too) their secret-looking parameters. (#76)
- An item of an open dropdown could not be picked: pressing "Point at
  element" reached the page, and a menu closing on a press outside it (Radix,
  MUI) closed first. Presses on the widget now stay in it, and its buttons
  leave the focus where it is. (#97)
- A comment on an element with a generated id (React's `useId`, MUI, Ember,
  Headless UI, Vue, Angular Material…), or inside one, lost its element after
  a reload: its selector named the id, which the next load changes. Such ids
  are now skipped, and the selector climbs to a written id or the element's
  position.
- Opening, closing or resizing the panel wiped the host page's own inline
  styles: the `body` padding a MUI or Bootstrap modal sets for its hidden
  scrollbar, which left the page shifted after the modal closed, and the
  page's cursor and `user-select`. The docked panel now squeezes the page
  through `html`'s padding, and the widget puts back every inline value it
  changes. (#65)
- The hook log lost lines when several processes wrote it at once (other
  sessions, the agents' own hooks): each line rewrote the whole log, dropping
  what was appended in between. Each line is now appended.
- An open conversation did not scroll when a message arrived: Claude's
  answer, its steps or the reader's own message landed below the fold. Read
  to its end, the conversation now follows what arrives; scrolled up, it keeps
  its place and its button to the latest message; a message the reader sends
  always brings it to the end.
- A comment started on one page and saved after following an in-app link was
  filed on the new page, with a quote or an element from the first: the agent
  went to the wrong page and its mark showed nowhere. A comment is now filed
  on the page it was started on, and its quote and element are marked only
  there.
- A commented text or element scrolled out of a scrolling box (an
  `overflow: auto` sidebar, a list) kept its rainbow or frame and its bubble,
  drawn outside the box over the rest of the page. A mark now shows only where
  its text or element does, cut at the box's edges; its bubble sits on the
  part that shows.
- While pointing at an element, a press on it also reached the page: a menu
  that opens on `pointerdown` opened, a popover's click-outside handler closed
  it, a drag handle started dragging, an input took the focus. The page now
  gets no `pointerdown`, `mousedown`, `pointerup`, `mouseup` or `click` on the
  element being picked; the click only picks.
- Pointing at one of several elements that share a `data-testid` or an `id`
  (the items of a list) anchored the comment to the first of them: its
  outline, *center on element* and the agent's selector. The selector now
  stops at a test id or id only when it names the element alone, and climbs
  on by position otherwise; a test id holding a quote is escaped. A comment
  saved before this fix finds the element with its saved text, or none rather
  than a wrong one.
- A comment whose `url` was not a full URL (a hand-edited comments file, or
  another client) made the widget vanish as soon as the panel drew it, and it
  stayed gone in that tab until the comment was deleted. The widget now shows
  that comment's route; a comment it cannot draw says so, with its delete
  button, next to the others; and the server keeps only `http` and `https`
  URLs.
- A text selection across several elements (two paragraphs, list items, table
  cells) could not be commented on, and neither could text styled by CSS
  (`text-transform`) or around hidden text, a `<select>` or a `<textarea>`:
  no *Comment* button showed. The widget now quotes the page's own text. The
  *Comment* button sits above the start of the selection, not at the left of
  its whole box.
- A reader's message with a line break split the server's event line, and
  the manager read a truncated follow-up. The texts on an event line are now
  JSON strings, their line breaks escaped.
- After refusing a request body too large, the server kept the connection
  open with the rest of the body unread: the next request on it hung. It now
  closes it.
- A long current step under a comment was cut off mid-word instead of ending
  with an ellipsis, and its working dots were hidden; it now ends with one
  ellipsis, and the dots show whenever the step fits.
- An agent that claimed its comment with a relative `--project` (`--project .`
  after a `cd`) worked with no locks and no progress: the hooks now bind it to
  the project `claim.mjs` found, which it prints.
- Files outside the project (an `editable` folder such as `../api`) were
  never locked: the locks now cover the whole git repository the project is
  in, and the widget shows those files as `../api/…`.
- An agent could write files from Bash (`sed -i`, an inline Python or Node
  script, `cat >`, `tee`), where no lock covers them: agents edited the same
  file at once. The hooks now refuse those commands to an agent working on a
  comment and ask for Edit or Write, and the agent's prompt says so. A
  command whose files are all visibly outside the repository (a scratch file
  in `/tmp`) still runs.
- The file locks and the progress never worked in the agents: the hooks were
  declared in the skill, and a skill's hooks do not fire in subagents. The
  plugin now declares them, and they skip Node unless an agent works on a
  comment.
- A build that failed kept its build lock until the agent stopped.
- An agent still working after the reader stopped it recorded steps that then
  showed under the next run.
- Tools called in parallel recorded the agent's thinking and messages twice.
- A claim or an answer chained with a command that failed was ignored: the
  agent worked without file locks, or kept its locks after answering.
- A binding left by a killed agent made every Claude Code session start Node
  for each tool call; bindings silent for two hours are now ignored and pruned.
- Two processes could break the same abandoned lock on the comments file and
  both write it, losing one change.
- Claude's answers no longer carry the run's steps in `comments.json`.

### Security

- **The server refuses changes from other origins.** A request that would
  change comments (`POST`, `PATCH`, `DELETE`) from a page whose origin the
  server does not let in gets 403: a page of another site could otherwise
  write comments and images, and start agents, without reading the answer.
  Requests with no origin (scripts, curl) still pass.

## 0.1.0 - 2026-09-29

First release.

### Added

- Install as a Claude Code plugin, straight from GitHub:
  `claude plugin marketplace add annotant/annotant#stable`. The `stable`
  branch holds the released versions, with the built widget; `main` is where
  development happens.
- `/code-buddy:code-buddy [dir]` and `init [dir]` target a folder of the
  repository, such as `web`.
- A mascot drifts at the bottom of the panel, in its own strip so it never
  covers the comments. It keeps still under `prefers-reduced-motion`, and is
  hidden when the window is under 560 px tall.
- The panel's bottom-right corner shows the plugin's version and links to the
  project on GitHub.
- MIT license, contribution guide, code of conduct and security policy.

### Changed

- The widget's blues come from the mascot's body, keeping readable contrast.

### Fixed

- Hooks failed with `MODULE_NOT_FOUND` when Code Buddy ran as a plugin.
- The floating panel squeezed the page; it now floats over it, and only the
  docked panel makes room.
- Leaving a new comment or a thread on a page without comments showed an
  empty panel; it now returns to the open comments.
- The server sent the text of its exceptions to the browser; it now answers
  with fixed messages (400 invalid JSON, 413 body too large, 500 internal
  error) and logs the details.
- The widget's API client dropped request headers passed as a `Headers` object
  or an array.
- The widget bundled React without its license notice: the notices now stay in
  `widget.js`, and `dist/THIRD_PARTY_LICENSES.txt` carries the full license of
  every bundled package.
