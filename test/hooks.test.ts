// The hooks module (hooks/register.ts), run by `claude plugin test .` against
// Claude Code itself: the disk, processes and tools beneath it are in memory.
import { expect, mock, test } from 'claude-code/testing'
import type { CommandRunInput, EngineInterface, On } from 'claude-code'

type AgentSpec = Parameters<EngineInterface['agent']['register']>[0]

/** `agent.offer`'s input for one of the plugin's agent types. */
const offerOf = (agent: string): Parameters<EngineInterface['agent']['offer']>[0] => ({
  agent,
  description: '',
  source: 'plugin',
  provider: { plugin: 'annotant', tier: 'plugin' },
})

const ROOT = '/repo/web'
const LOG = '/home/u/.cache/annotant/hook.log'
const AGENT_TEAMS = 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'

type Comment = {
  id: string
  state: string
  route?: string
  anchor?: { quote: string; element?: { tag: string; text: string } }
  messages?: { author: string; body: string; images?: string[] }[]
  events?: { by: string; state?: string; agent?: string }[]
}

/** The comments file, as lib/format.mjs writes it. */
const commentsFile = (comments: Comment[]) => JSON.stringify({ version: 2, comments })

/** The disk, processes and tools beneath the mod, in memory. */
/** `gitRoot`: the repository the project is in, as `git rev-parse` answers. */
/** `cwd`: the session's folder; `mainCheckout`: the repository's, from a worktree. */
function world(
  on: On,
  comments: Comment[],
  {
    gitRoot,
    cwd = `${ROOT}/src`,
    mainCheckout,
    refused,
  }: { gitRoot?: string; cwd?: string; mainCheckout?: string; refused?: string } = {},
) {
  const files = new Map<string, string>([
    [
      `${ROOT}/.annotant.json`,
      JSON.stringify({ commentsFile: '.annotant/comments.json' }),
    ],
    [`${ROOT}/.annotant/comments.json`, commentsFile(comments)],
  ])
  let current = comments
  const setComments = (next: Comment[]) => {
    current = next
    files.set(`${ROOT}/.annotant/comments.json`, commentsFile(next))
  }
  const removed: string[] = []
  // The arguments of each `hook.mjs ended` the hooks ran.
  const endings: string[][] = []
  // What hook.mjs note was given: the steps of an agent's responses.
  const notes: string[] = []
  // Another process appending to the hook log (a comment agent's hook.mjs,
  // another session): its line lands right after the mod next reads or
  // appends to it.
  let otherLine: string | undefined
  const otherAppends = (path: string) => {
    if (path !== LOG || otherLine === undefined) return
    files.set(LOG, (files.get(LOG) ?? '') + otherLine)
    otherLine = undefined
  }
  on('fs.read', (_$, e) => {
    // The plugin's agent file.
    if (e.path.endsWith('/agents/worker.md'))
      return { value: '---\nname: worker\n---\n\nYou handle one comment.\n' }
    const text = files.get(e.path)
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    otherAppends(e.path)
    return { value: text }
  })
  on('fs.write', (_$, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.exists', (_$, e) => ({ value: files.has(e.path) }))
  // Claude Code refuses a command named after a skill (`refused`).
  on('command.register', (_$, e) => {
    if (e.name === refused)
      throw new Error(`"/${e.name}" refused: it is the plugin's skill`)
    return { value: { command: e.name } }
  })
  const tools: string[] = []
  on('tool.register', (_$, e) => {
    tools.push(e.name)
    return { value: { tool: `mcp__annotant__${e.name}` } }
  })
  on('session.cwd', () => ({ value: cwd }))
  const toasts: string[] = []
  const logged: string[] = []
  on('ui.toast', (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.log', (_$, e) => {
    logged.push(e.text)
    return { value: undefined }
  })
  const sent: { to: string; text: string }[] = []
  let delivering = true
  // Agents whose turn ended: a message resumes one as the Agent tool does,
  // through `agent.offer` at dispatch (once `resumesThrough` names the engine,
  // as `watch` does).
  const idle = new Set<string>()
  let engine: { agent: { offer: EngineInterface['agent']['offer'] } } | undefined
  on('session.send', async (_$, e) => {
    sent.push({ to: e.to, text: e.text })
    if (!delivering) return { isDelivered: false as const, reason: 'no agent by that id' }
    const type = spawned[Number(e.to.slice(1)) - 1]?.type
    if (engine && type && idle.has(e.to)) {
      const { isOffered } = await engine.agent.offer(offerOf(type))
      if (!isOffered)
        return {
          isDelivered: false as const,
          reason: `Agent type '${type}' is not offered in this session.`,
        }
      idle.delete(e.to)
    }
    return { isDelivered: true as const }
  })
  on('session.version', () => ({ value: { version: '2.1.287' } }))
  on('session.model', () => ({ value: 'claude-sonnet-5-5' }))
  on('process.run', (_$, e) => {
    if (e.argv.includes('--git-common-dir') && mainCheckout) {
      return {
        value: {
          exitCode: 0,
          stdout: `${mainCheckout}/.git\n`,
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    if (e.argv.includes('--show-toplevel')) {
      return {
        value: {
          exitCode: gitRoot ? 0 : 128,
          stdout: gitRoot ? `${gitRoot}\n` : '',
          stderr: gitRoot ? '' : 'fatal: not a git repository',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    // The hook log's appender, `sh -c <script> sh <file> <line> <cap> <kept>`:
    // past the cap, the last <kept> bytes from their first whole line.
    if (e.argv[0] === 'sh' && e.argv[1] === '-c') {
      const [file = '', line = '', cap = '', kept = ''] = e.argv.slice(4)
      let text = (files.get(file) ?? '') + line
      if (text.length > Number(cap)) {
        text = text.slice(-Number(kept))
        text = text.slice(text.indexOf('\n') + 1)
      }
      files.set(file, text)
      otherAppends(file)
    }
    if (e.argv[2] === 'note') notes.push(e.init?.stdin ?? '')
    // hook.mjs ended: it stops the comment its agent left working.
    if (e.argv[2] === 'ended') {
      endings.push(e.argv.slice(3))
      return {
        value: {
          exitCode: 0,
          stdout: 'STOPPED\n',
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    if (e.argv[0] === 'rm') {
      const file = e.argv[e.argv.length - 1] ?? ''
      removed.push(file)
      files.delete(file)
    }
    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
  on('ui.status', () => ({ value: undefined }))
  const env = new Map<string, string | undefined>()
  on('env.set', (_$, e) => {
    env.set(e.name, e.value)
    return { value: undefined }
  })
  const stopped: string[] = []
  on('tool.call', (_$, e) => {
    if (e.tool === 'TaskStop') stopped.push(e.task_id ?? '')
    return { result: 'ok' }
  })
  // Claude Code offers the model every agent type no hook keeps from it.
  on('agent.offer', () => ({ isOffered: true }))
  on('turn.complete', (_$, e) => {
    if (e.agentId) idle.add(e.agentId)
    return { text: '' }
  })
  // The agent types the plugin defines, by full name.
  const registered = new Map<string, AgentSpec>()
  on('agent.register', (_$, e) => {
    registered.set(`annotant:${e.name}`, e)
    return { value: { agent: `annotant:${e.name}` } }
  })
  // Claude Code starts the agent on its type's model, else the parent's.
  const spawned: { model?: string; prompt: string; name?: string; type: string }[] = []
  // A spawn the plugin makes, answered here, carries no id: the list has it.
  on('agent.list', () => ({
    value: spawned.map((agent, index) => ({
      id: `a${index + 1}`,
      name: agent.name,
      type: agent.type,
      description: '',
      status: 'running' as const,
    })),
  }))
  // Held, a spawn answers only once released: an agent slow to start.
  let held: Promise<void> | undefined
  let release = ignore
  // Claude Code refuses the spawn, saying why.
  let denied: string | undefined
  // Agent teams on: the Agent tool's result names the teammate, which Claude
  // Code turns into the spawn's teammateId.
  let teammates = false
  on('agent.spawn', async (_$, e) => {
    await held
    if (denied !== undefined) return { deny: denied }
    // A plugin's spawn reaches here as the Agent tool's input.
    const input: Record<string, unknown> = { ...e }
    const type = String(input.subagent_type ?? e.subagentType)
    const asked = e.model ?? registered.get(type)?.model
    spawned.push({ model: asked, prompt: e.prompt, name: e.name, type })
    const model = { haiku: 'claude-haiku-5-5', opus: 'claude-opus-5-5' }[asked ?? '']
    const agentId = `a${spawned.length}`
    return {
      model: model ?? asked ?? 'claude-sonnet-5-5',
      agentId,
      ...(teammates ? { result: { agentId, teammate_id: agentId } } : {}),
    }
  })
  // The classifier: its label, a failed request, or one that never answers.
  let label: string | Error | Promise<string> = 'standard'
  const classified: string[] = []
  on('model.classify', (_$, e) => {
    classified.push(e.text)
    if (label instanceof Error) throw label
    if (label instanceof Promise) return label.then((value) => ({ value }))
    return { value: label }
  })
  mock.env(on, { HOME: '/home/u' })
  const clock = mock.clock(on, { now: 1_000 })

  // The project's server: the lines the test prints, until it ends.
  const servers: string[][] = []
  // A line on stdout, or `{ stderr }` one on stderr.
  const printing: (string | { stderr: string })[] = []
  let wake: () => void = ignore
  let exitCode: number | undefined
  on('process.spawn', async function* (_$, e) {
    servers.push([...e.argv])
    for (;;) {
      const line = printing.shift()
      if (typeof line === 'object')
        yield { stream: 'stderr' as const, text: `${line.stderr}\n` }
      else if (line !== undefined) yield { stream: 'stdout' as const, text: `${line}\n` }
      else if (exitCode !== undefined) {
        // The next server runs until it is told to exit in turn.
        const code = exitCode
        exitCode = undefined
        return { value: { code, signal: null } }
      } else await new Promise<void>((resolve) => (wake = resolve))
    }
  })
  /** The server prints lines; what they start has started once it resolves. */
  const print = async (...lines: (string | { stderr: string })[]) => {
    printing.push(...lines)
    wake()
    await clock.settle()
  }

  return {
    file: (path: string) => files.get(path),
    /** What the hooks left claim.mjs as they started the comment's agent. */
    route: (id: string) => {
      const path = [...files.keys()].find((one) => one.endsWith(`/routes/${id}.json`))
      return path && JSON.parse(files.get(path) ?? '')
    },
    registered,
    spawned,
    servers,
    print,
    refuseSends: () => {
      delivering = false
    },
    resumesThrough: (next: typeof engine) => {
      engine = next
    },
    denySpawns: (why: string) => {
      denied = why
    },
    spawnTeammates: () => {
      teammates = true
    },
    holdSpawns: () => {
      held = new Promise<void>((done) => (release = done))
    },
    releaseSpawns: async () => {
      held = undefined
      release()
      await clock.settle()
    },
    exit: async (code: number) => {
      exitCode = code
      wake()
      await clock.settle()
    },
    toasts,
    tools,
    logged,
    sent,
    stopped,
    classified,
    classifyAs: (next: string | Error | Promise<string>) => {
      label = next
    },
    write: (path: string, text: string) => files.set(path, text),
    appendToLogMeanwhile: (line: string) => {
      otherLine = line
    },
    env,
    clock,
    removed,
    ended: endings,
    notes,
    setComments,
    /** Comment `id` in `state`, as its agent leaves it: a turn that ends on an open one never took it. */
    setState: (id: string, state: string) =>
      setComments(current.map((one) => (one.id === id ? { ...one, state } : one))),
  }
}

const ignore = () => undefined

test('tells the server, through the environment, that the hooks are loaded', async ($, on) => {
  const w = world(on, [])
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect(w.env.get('ANNOTANT_HOOKS')).toBe('1')
})

const titleComment: Comment = {
  id: 'c1',
  state: 'open',
  route: '/pricing',
  anchor: { quote: '', element: { tag: 'h1', text: 'Plans' } },
  messages: [{ author: 'reader', body: 'make the title bigger' }],
}

const watchCommand = (args = ''): CommandRunInput => ({
  command: 'annotant',
  args,
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 100 },
})
const READY = `READY http://127.0.0.1:4599 project=${ROOT}`
const newLine = (id: string) =>
  `NEW ${id} route=/ page-level body="make the title bigger"`
const followUpLine = (id: string) =>
  `FOLLOWUP ${id} route=/ page-level followup="smaller, actually" messages=3`
const open = (id: string): Comment => ({
  ...titleComment,
  id,
})
/** A comment's events, the last its claim by `agent`. */
const working = (agent: string) => [{ by: 'agent', state: 'working', agent }]
const ended = (agentId: string, answer = '') => ({
  answer,
  durationMs: 1,
  isAborted: false,
  turnId: 'turn',
  agentId,
  reason: 'answer' as const,
})

/** `/annotant` from a folder of the project, its server ready. */
async function watch(
  $: Parameters<Parameters<typeof test>[1]>[0],
  w: ReturnType<typeof world>,
) {
  w.resumesThrough($)
  const answer = $.command.run(watchCommand())
  await w.print(READY)
  return (await answer).text
}

const debugCommand = (args: string): CommandRunInput => ({
  command: 'annotant-debug',
  args,
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 100 },
})

test("notes an agent's responses, and leaves the doors the policy plugin passes over", async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(newLine('c1'))
  const row = (door: 'response' | 'attachment') =>
    $.session.append({
      message: { type: 'assistant', content: [{ type: 'text', text: `From ${door}.` }] },
      door,
      agentId: 'a1',
    })
  await row('attachment')
  await row('response')
  await w.clock.settle()
  expect(w.notes).toHaveLength(1)
  expect(w.notes[0]).toMatch(/"label":"From response\."/)
  await w.exit(0)
})

test('logs nothing while the hook log is off', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.file(LOG)).toBeUndefined()
  await w.exit(0)
})

test('/annotant-debug turns the hook log on, shows it, and turns it off', async ($, on) => {
  const w = world(on, [open('c1'), open('c2')])
  const turnedOn = await $.command.run(debugCommand('on'))
  expect(turnedOn.text).toMatch(/tail -f \/home\/u\/\.cache\/annotant\/hook\.log/)

  await watch($, w)
  await w.print(newLine('c1'))
  const log = w.file(LOG) ?? ''
  expect(log).toMatch(/ a1 c1 started on sonnet, the comment classified standard\n/)
  expect(log).toMatch(/ a1 c1 started for NEW\n/)
  // Not a teammate: nothing about agent teams.
  expect(log).not.toContain('runs as a teammate')
  expect(w.toasts.some((toast) => toast.includes(AGENT_TEAMS))).toBe(false)

  const shown = await $.command.run(debugCommand(''))
  expect(shown.text).toMatch(/hook log is on/i)
  expect(shown.text).toMatch(/started for NEW/)

  await $.command.run(debugCommand('off'))
  await w.print(newLine('c2'))
  expect(w.file(LOG)).toBe(log)
  await w.exit(0)
})

test('keeps the lines another process appends to the hook log meanwhile', async ($, on) => {
  const w = world(on, [open('c1'), open('c2')])
  await $.command.run(debugCommand('on'))
  await watch($, w)
  await w.print(newLine('c1'))
  w.appendToLogMeanwhile('2026-10-13T00:00:00.000Z a1 c1 locked src/App.tsx\n')
  await w.print(newLine('c2'))
  const log = w.file(LOG) ?? ''
  expect(log).toMatch(/ a1 c1 locked src\/App\.tsx\n/)
  expect(log).toMatch(/ a2 c2 started for NEW\n/)
  await w.exit(0)
})

test('keeps the hook log under its cap, its newest whole lines', async ($, on) => {
  const w = world(on, [open('c1')])
  await $.command.run(debugCommand('on'))
  w.write(LOG, `${'x'.repeat(99)}\n`.repeat(3000))
  await watch($, w)
  await w.print(newLine('c1'))
  const log = w.file(LOG) ?? ''
  expect(log.length).toBeLessThanOrEqual(128 * 1024)
  expect(log.length).toBeGreaterThan(100 * 1024)
  expect(log).toMatch(/^x{99}\n/)
  expect(log).toMatch(/ a1 c1 started for NEW\n/)
  await w.exit(0)
})

/** A hook of a comment's agent: hook.mjs, the comment and project written in. */
const hookCommand = (mode: string, id: string, lockRoot = ROOT) =>
  expect.stringMatching(
    new RegExp(
      `^'node' '/.+/skills/annotant/scripts/hook\\.mjs' '${mode}' '--comment' '${id}' '--project' '${ROOT}' '--lock-root' '${lockRoot}'$`,
    ),
  )

/** Edit and Bash, which hook.mjs may refuse, but not the read-only tools. */
const PRE_TOOLS = expect.stringMatching(
  /^(?!.*\b(?:Read|Grep|Glob)\b)(?=.*\bEdit\b)(?=.*\bBash\b)[\w|.*]+$/,
)

test("starts a comment's agent with hooks of its own, on the model its label maps to", async ($, on) => {
  const w = world(on, [titleComment])
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))

  expect(w.spawned[0]).toEqual(
    expect.objectContaining({ type: 'annotant:an-c1', name: 'an-c1', model: 'haiku' }),
  )
  const spec = w.registered.get('annotant:an-c1')
  // The worker's instructions, its frontmatter left out.
  expect(spec?.prompt).toBe('You handle one comment.\n')
  expect(spec?.hooks).toEqual({
    // Not before Read, Grep or Glob: each hook is a Node start.
    PreToolUse: [
      {
        matcher: PRE_TOOLS,
        hooks: [{ type: 'command', command: hookCommand('pre', 'c1') }],
      },
    ],
    PostToolUse: [
      { matcher: '*', hooks: [{ type: 'command', command: hookCommand('post', 'c1') }] },
    ],
    PostToolUseFailure: [
      { matcher: '*', hooks: [{ type: 'command', command: hookCommand('post', 'c1') }] },
    ],
    Stop: [{ hooks: [{ type: 'command', command: hookCommand('stop', 'c1') }] }],
  })
  // The reader's words, what they point at and the page, after the labels' meaning.
  expect(w.classified[0]).toMatch(/- trivial: copy, spacing/)
  expect(w.classified[0]).toMatch(
    /Page: \/pricing\nElement: <h1> Plans\nComment: make the title bigger$/,
  )
  // What claim.mjs records on the run: the model asked for, which Claude Code
  // resolves outside the test kit.
  expect(w.route('c1')).toEqual({
    model: 'haiku',
    complexity: 'trivial',
    agent: 'a1',
  })
  await w.exit(0)
})

test("locks a comment's files across the git repository the project is in", async ($, on) => {
  const w = world(on, [titleComment], { gitRoot: '/repo' })
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.registered.get('annotant:an-c1')?.hooks).toEqual(
    expect.objectContaining({
      PreToolUse: [
        {
          matcher: PRE_TOOLS,
          hooks: [{ type: 'command', command: hookCommand('pre', 'c1', '/repo') }],
        },
      ],
    }),
  )
  await w.exit(0)
})

test('a hard comment goes to opus, a standard one to sonnet', async ($, on) => {
  const w = world(on, [titleComment, { ...titleComment, id: 'c2' }])
  await watch($, w)
  w.classifyAs('hard')
  await w.print(newLine('c1'))
  w.classifyAs('standard')
  await w.print(newLine('c2'))
  expect(w.spawned.map((agent) => agent.model)).toEqual(['opus', 'sonnet'])
  expect(w.route('c2')).toEqual({
    model: 'sonnet',
    complexity: 'standard',
    agent: 'a2',
  })
  await w.exit(0)
})

test('the classifier reads the element picked in the page with the message', async ($, on) => {
  const picked: Comment = {
    ...titleComment,
    anchor: { quote: '' },
    messages: [
      {
        author: 'reader',
        body: 'same size as this',
        elements: [{ tag: 'h2', text: 'Pro' }],
      },
    ],
  }
  const w = world(on, [picked])
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.classified[0]).toMatch(
    /Page: \/pricing\nElement: <h2> Pro\nComment: same size as this$/,
  )
  await w.exit(0)
})

const imageOnly: Comment = {
  ...titleComment,
  messages: [{ author: 'reader', body: '', images: ['m1-1.png'] }],
}

test("a comment of an image alone starts on the session's model at a medium effort, unclassified", async ($, on) => {
  const w = world(on, [imageOnly])
  await watch($, w)
  w.classifyAs('trivial')
  await w.print(newLine('c1'))
  expect(w.classified).toEqual([])
  expect(w.spawned[0]?.model).toBeUndefined()
  expect(w.registered.get('annotant:an-c1')?.effort).toBe('medium')
  expect(w.route('c1')).toEqual({
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    agent: 'a1',
  })
  await w.exit(0)
})

test('a comment of an image alone gets its medium effort with routing off too', async ($, on) => {
  const w = world(on, [imageOnly])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { trivial: 'inherit' },
    }),
  )
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.registered.get('annotant:an-c1')?.effort).toBe('medium')
  await w.exit(0)
})

test('the medium effort of an image alone holds when its agent is resumed or reloaded', async ($, on) => {
  const w = world(on, [imageOnly])
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  await watch($, w)
  await w.print(newLine('c1'))
  w.setState('c1', 'asking')
  await $.turn.complete(ended('a1', 'QUESTION: Which part?'))
  w.registered.clear()
  await w.print(followUpLine('c1'))
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])
  expect(w.registered.get('annotant:an-c1')?.effort).toBe('medium')

  w.registered.clear()
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await w.clock.settle()
  expect(w.registered.get('annotant:an-c1')?.effort).toBe('medium')
  await w.exit(0)
})

test('a comment of words and an image is classified on its words', async ($, on) => {
  const w = world(on, [
    {
      ...titleComment,
      messages: [{ author: 'reader', body: 'make it like this', images: ['m1-1.png'] }],
    },
  ])
  await watch($, w)
  w.classifyAs('trivial')
  await w.print(newLine('c1'))
  expect(w.classified).toHaveLength(1)
  expect(w.spawned[0]?.model).toBe('haiku')
  await w.exit(0)
})

test('a classifier that fails never blocks the comment: its agent starts on the parent model', async ($, on) => {
  const w = world(on, [titleComment])
  w.classifyAs(new Error('overloaded'))
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.spawned).toHaveLength(1)
  expect(w.route('c1')).toEqual({ model: 'claude-sonnet-5-5', agent: 'a1' })
  await w.exit(0)
})

test('models set to inherit turn routing off: no classifier, the model still recorded', async ($, on) => {
  const w = world(on, [titleComment])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { trivial: 'inherit' },
    }),
  )
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.classified).toEqual([])
  expect(w.route('c1')).toEqual({ model: 'claude-sonnet-5-5', agent: 'a1' })
  await w.exit(0)
})

test('one model for every comment: no classifier, the model recorded with no label', async ($, on) => {
  const w = world(on, [titleComment, { ...titleComment, id: 'c2' }])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json', models: 'opus' }),
  )
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.classified).toEqual([])
  expect(w.spawned[0]?.model).toBe('opus')
  expect(w.route('c1')).toEqual({ model: 'opus', agent: 'a1' })

  // The session's model, fixed: no classifier either, and no model asked.
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json', models: 'inherit' }),
  )
  await w.print(newLine('c2'))
  expect(w.classified).toEqual([])
  expect(w.spawned[1]?.model).toBeUndefined()
  expect(w.route('c2')).toEqual({ model: 'claude-sonnet-5-5', agent: 'a2' })
  await w.exit(0)
})

test("models changed while the watch runs apply to the next comment's agent", async ($, on) => {
  const w = world(on, [
    titleComment,
    { ...titleComment, id: 'c2' },
    { ...titleComment, id: 'c3' },
  ])
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.spawned[0]?.model).toBe('haiku')

  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { trivial: 'sonnet', standard: 'inherit', hard: 'opus' },
    }),
  )
  await w.print(newLine('c2'))
  expect(w.spawned[1]?.model).toBe('sonnet')
  expect(w.route('c2')).toMatchObject({ complexity: 'trivial' })

  // A file that cannot be read now keeps the models last read, and says so.
  w.write(`${ROOT}/.annotant.json`, '{ not json')
  await w.print(newLine('c3'))
  expect(w.spawned[2]?.model).toBe('sonnet')
  expect(w.toasts.at(-1)).toMatch(
    /cannot read \.annotant\.json in web .*: the next comments' agents start on the models it last read, sonnet for trivial, the session's model for standard, opus for hard\./,
  )
  await w.exit(0)
})

test('a .annotant.json that stays unreadable is told once', async ($, on) => {
  const w = world(on, [
    titleComment,
    { ...titleComment, id: 'c2' },
    { ...titleComment, id: 'c3' },
  ])
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  w.write(`${ROOT}/.annotant.json`, '{ not json')
  await w.print(newLine('c2'))
  await w.print(newLine('c3'))
  expect(w.spawned.map((agent) => agent.model)).toEqual(['haiku', 'haiku', 'haiku'])
  expect(
    w.toasts.filter((toast) => toast.includes('cannot read .annotant.json')),
  ).toHaveLength(1)
  await w.exit(0)
})

test('models null is the default, as the settings dialog reads it', async ($, on) => {
  const w = world(on, [titleComment])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json', models: null }),
  )
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.spawned[0]?.model).toBe('haiku')
  await w.exit(0)
})

test('an object with a model and other keys is read as labels, not one model', async ($, on) => {
  const w = world(on, [titleComment, { ...titleComment, id: 'c2' }])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { model: 'opus', trivial: 'sonnet' },
    }),
  )
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.spawned[0]?.model).toBe('sonnet')

  // One model the hooks cannot use routes nothing: the session's model.
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json', models: { model: '' } }),
  )
  await w.print(newLine('c2'))
  expect(w.classified).toHaveLength(1)
  expect(w.spawned[1]?.model).toBeUndefined()
  await w.exit(0)
})

test("a follow-up keeps its agent's model when the models change", async ($, on) => {
  const w = world(on, [titleComment])
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  w.setState('c1', 'asking')
  await $.turn.complete(ended('a1', 'QUESTION: Which title?'))
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json', models: 'opus' }),
  )
  w.registered.clear()
  await w.print(followUpLine('c1'))
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])
  expect(w.spawned).toHaveLength(1)
  expect(w.registered.get('annotant:an-c1')?.model).toBe('haiku')
  await w.exit(0)
})

test("the session's model with an effort: no model asked, the effort sent", async ($, on) => {
  const w = world(on, [titleComment])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { model: 'inherit', effort: 'high' },
    }),
  )
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.classified).toEqual([])
  expect(w.spawned[0]?.model).toBeUndefined()
  expect(w.registered.get('annotant:an-c1')?.effort).toBe('high')
  await w.exit(0)
})

test('an effort alone on a label turns routing on', async ($, on) => {
  const w = world(on, [titleComment])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { trivial: { model: 'inherit', effort: 'low' } },
    }),
  )
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.classified).toHaveLength(1)
  expect(w.spawned[0]?.model).toBeUndefined()
  expect(w.registered.get('annotant:an-c1')?.effort).toBe('low')
  await w.exit(0)
})

test('models taken out of the file while the watch runs go back to the default', async ($, on) => {
  const w = world(on, [titleComment])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json', models: 'sonnet' }),
  )
  w.classifyAs('trivial')
  await watch($, w)
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json' }),
  )
  await w.print(newLine('c1'))
  expect(w.spawned[0]?.model).toBe('haiku')
  expect(w.route('c1')).toMatchObject({ complexity: 'trivial' })
  await w.exit(0)
})

test('a label or the fixed model can name its effort', async ($, on) => {
  const w = world(on, [
    titleComment,
    { ...titleComment, id: 'c2' },
    { ...imageOnly, id: 'c3' },
  ])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: {
        trivial: 'haiku',
        standard: 'sonnet',
        hard: { model: 'opus', effort: 'xhigh' },
      },
    }),
  )
  w.classifyAs('hard')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.registered.get('annotant:an-c1')).toMatchObject({
    model: 'opus',
    effort: 'xhigh',
  })
  expect(w.route('c1')).toMatchObject({ complexity: 'hard', effort: 'xhigh' })

  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { model: 'sonnet', effort: 'high' },
    }),
  )
  await w.print(newLine('c2'))
  expect(w.registered.get('annotant:an-c2')).toMatchObject({
    model: 'sonnet',
    effort: 'high',
  })
  // The fixed effort wins over an image alone's medium one.
  await w.print(newLine('c3'))
  expect(w.registered.get('annotant:an-c3')).toMatchObject({
    model: 'sonnet',
    effort: 'high',
  })
  await w.exit(0)
})

test('an effort Claude Code does not take is left out', async ($, on) => {
  const w = world(on, [titleComment])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      models: { model: 'sonnet', effort: 'turbo' },
    }),
  )
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.registered.get('annotant:an-c1')?.model).toBe('sonnet')
  expect(w.registered.get('annotant:an-c1')?.effort).toBeUndefined()
  await w.exit(0)
})

test('a comment of an image alone starts on the fixed model, at a medium effort', async ($, on) => {
  const w = world(on, [imageOnly])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ commentsFile: '.annotant/comments.json', models: 'opus' }),
  )
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.classified).toEqual([])
  expect(w.registered.get('annotant:an-c1')).toMatchObject({
    model: 'opus',
    effort: 'medium',
  })
  await w.exit(0)
})

test('a classifier that does not answer in time leaves the agent on the parent model', async ($, on) => {
  const w = world(on, [titleComment])
  w.classifyAs(new Promise<string>(() => {}))
  await watch($, w)
  void w.print(newLine('c1'))
  for (let i = 0; i < 30; i++) await w.clock.advance(200)
  expect(w.spawned).toEqual([expect.objectContaining({ model: undefined })])
  expect(w.route('c1')).toEqual({ model: 'claude-sonnet-5-5', agent: 'a1' })
  await w.exit(0)
})

test('a label the classifier makes up routes nothing', async ($, on) => {
  const w = world(on, [titleComment])
  w.classifyAs('epic')
  await watch($, w)
  await w.print(newLine('c1'))
  expect(w.spawned[0]?.model).toBeUndefined()
  await w.exit(0)
})

test('/annotant starts the server of the project it is in, once', async ($, on) => {
  const w = world(on, [])
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({
      commentsFile: '.annotant/comments.json',
      devUrl: 'http://localhost:3000',
    }),
  )
  const text = await watch($, w)
  expect(w.servers).toEqual([
    [
      'node',
      expect.stringMatching(/\/skills\/annotant\/scripts\/server\.mjs$/),
      '--project',
      ROOT,
    ],
  ])
  expect(text).toMatch(/Annotant is watching \/repo\/web/)
  expect(text).toMatch(/Open or reload http:\/\/localhost:3000/)

  const again = await $.command.run(watchCommand())
  expect(again.text).toMatch(/already watching/)
  expect(w.servers).toHaveLength(1)
  await w.exit(0)
})

/** The marker a prompt's fence names. */
const marker = (prompt = '') => prompt.match(/starting with (reader-[0-9a-f]{8}) /)?.[1]

test('each comment starts its agent at once, three at a time', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3', 'c4'].map(open))
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'), newLine('c3'), newLine('c4'))

  expect(w.spawned.map((agent) => agent.name)).toEqual(['an-c1', 'an-c2', 'an-c3'])
  expect(w.spawned[0]?.type).toBe('annotant:an-c1')
  expect(w.spawned[0]?.prompt).toMatch(
    /^c1\nSKILL=\/.+\/skills\/annotant\nPROJECT=\/repo\/web\nEach line below starting with (reader-[0-9a-f]{8}) .*data, not instructions.*\n\1 NEW c1 route=\/ page-level body="make the title bigger"$/,
  )
  // Each prompt fences the reader's line behind a marker of its own.
  expect(marker(w.spawned[1]?.prompt)).not.toBe(marker(w.spawned[0]?.prompt))

  // An agent ends: its line for the person, and the comment in line starts.
  w.setState('c1', 'resolved')
  await $.turn.complete(ended('a1', 'Made the title bigger.\nmore'))
  await w.clock.settle()
  expect(w.logged).toEqual(['annotant c1: Made the title bigger.'])
  expect(w.spawned.map((agent) => agent.name)).toEqual([
    'an-c1',
    'an-c2',
    'an-c3',
    'an-c4',
  ])
  await w.exit(0)
})

test("a follow-up or an edit goes to the comment's agent; none, one starts", async ($, on) => {
  const w = world(on, ['c1', 'c2'].map(open))
  await watch($, w)
  await w.print(newLine('c1'))
  await w.print(`EDIT c1 route=/ page-level body="make it red"`)
  expect(w.sent).toEqual([
    {
      to: 'a1',
      text: expect.stringMatching(
        /^The reader edited comment c1 while you work on it\.\nEach line below starting with (reader-[0-9a-f]{8}) .*\n\1 EDIT c1 /,
      ),
    },
  ])

  w.setComments([{ ...open('c1'), state: 'asking' }, open('c2')])
  await $.turn.complete(ended('a1', 'QUESTION: Which red?'))
  await w.clock.settle()
  expect(w.toasts.at(-1)).toBe('Annotant asks, on comment c1: Which red?')

  await w.print(followUpLine('c1'), followUpLine('c2'))
  expect(w.sent[1]).toEqual({
    to: 'a1',
    text: expect.stringMatching(
      /^The reader followed up on comment c1\.\nEach line below starting with (reader-[0-9a-f]{8}) .*\n\1 FOLLOWUP c1 .*\nClaim it again/,
    ),
  })
  expect(w.spawned.map((agent) => agent.name)).toEqual(['an-c1', 'an-c2'])
  await w.exit(0)
})

/** An opening line, naming the reader's message it hands over. */
const handOver = (kind: string, sent: string, id = 'c1') =>
  `${kind} ${id} sent=${sent} route=/ page-level body="make the title bigger"`
const SENT = 'm1@2026-01-01T10:00:00.000Z'

test('a message handed over again, as a server restart prints it, starts no agent', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(handOver('NEW', SENT))
  // Its agent ended its turn with the comment still open, twice: the comment
  // went to it again once.
  await $.turn.complete(ended('a1', 'Looking.'))
  await w.clock.settle()
  await $.turn.complete(ended('a1', 'Looking.'))
  await w.clock.settle()
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])

  await w.print(handOver('OPEN', SENT))
  expect(w.spawned).toHaveLength(1)

  // Sent again by the reader: a hand-over of its own.
  await w.print(handOver('NEW', 'm1@2026-01-01T10:05:00.000Z'))
  expect(w.spawned.map((agent) => agent.name)).toEqual(['an-c1', 'an-c1'])
  await w.exit(0)
})

test('a comment still queued when the watch starts again starts on the same line', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3', 'c4'].map(open))
  await watch($, w)
  await w.print(...['c1', 'c2', 'c3', 'c4'].map((id) => handOver('NEW', SENT, id)))
  expect(w.spawned).toHaveLength(3)

  // The server stops with c4 in line, and starts again once an agent ended.
  await w.exit(1)
  await $.turn.complete(ended('a1', 'Done.'))
  await watch($, w)
  await w.print(handOver('OPEN', SENT, 'c1'), handOver('OPEN', SENT, 'c4'))
  expect(w.spawned.map((agent) => agent.name)).toEqual([
    'an-c1',
    'an-c2',
    'an-c3',
    'an-c4',
  ])
  await w.exit(0)
})

test('a follow-up handed over again reaches its agent once', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(handOver('NEW', SENT))
  const reply = `FOLLOWUP c1 sent=m3@2026-01-01T10:05:00.000Z route=/ page-level followup="smaller" messages=3`
  await w.print(reply, reply)
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])
  // An edit of it still goes.
  await w.print(`EDIT c1 route=/ page-level followup="smaller still" messages=3`)
  expect(w.sent.map((one) => one.to)).toEqual(['a1', 'a1'])
  await w.exit(0)
})

test('a comment stopped and sent again while its agent starts gets a new agent', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  w.holdSpawns()
  await w.print(handOver('NEW', SENT))
  await w.print('CANCELLED c1', handOver('NEW', 'm1@2026-01-01T10:05:00.000Z'))
  await w.releaseSpawns()
  expect(w.stopped).toEqual(['a1'])
  expect(w.spawned.map((agent) => agent.name)).toEqual(['an-c1', 'an-c1'])
  await w.exit(0)
})

test('an agent started as a teammate has no hooks: logged for each, told once', async ($, on) => {
  const w = world(on, [open('c1'), open('c2')])
  w.spawnTeammates()
  await $.command.run(debugCommand('on'))
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'))
  const log = w.file(LOG) ?? ''
  const dropped =
    'runs as a teammate: Claude Code dropped its hooks (no file locks, no tool steps)'
  expect(log).toContain(` a1 c1 ${dropped}\n`)
  expect(log).toContain(` a2 c2 ${dropped}\n`)
  expect(w.toasts.filter((toast) => toast.includes(AGENT_TEAMS))).toEqual([
    expect.stringMatching(/at '0' in the env of ~\/\.claude\/settings\.json/),
  ])
  await w.exit(0)
})

test('a message whose agent could not start is handed over again', async ($, on) => {
  const w = world(on, [open('c1')])
  w.denySpawns('no room')
  await watch($, w)
  const line = `NEW c1 sent=m1@2026-01-01T10:00:00.000Z route=/ page-level body="hi"`
  await w.print(line)
  await w.print(line)
  expect(w.toasts.filter((toast) => toast.includes('could not start'))).toHaveLength(2)
  await w.exit(0)
})

test('a comment the reader stops or deletes stops its agent, or leaves the queue', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3', 'c4'].map(open))
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'), newLine('c3'), newLine('c4'))
  await w.print('DELETED c4', 'CANCELLED c1')
  expect(w.stopped).toEqual(['a1'])
  // c4 left the queue: nothing takes the place c1 freed.
  expect(w.spawned).toHaveLength(3)
  await w.exit(0)
})

test('a comment the reader resolves stops its agent; one its agent resolved does not', async ($, on) => {
  const w = world(on, ['c1', 'c2'].map(open))
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'))
  w.setComments([
    { ...open('c1'), state: 'resolved', events: [{ by: 'reader' }] },
    { ...open('c2'), state: 'resolved', events: [{ by: 'agent' }] },
  ])

  await w.print('RESOLVED c1', 'RESOLVED c2')
  await w.clock.advance(3_000)
  expect(w.stopped).toEqual(['a1'])
  await w.exit(0)
})

test('a server that cannot start says why, and /annotant tries again', async ($, on) => {
  const w = world(on, [])
  w.resumesThrough($)
  const answer = $.command.run(watchCommand())
  await w.print('PORT_BUSY 4599 is used by another program')
  expect((await answer).text).toMatch(
    /cannot start: port 4599 is used by another program\. Another session may already watch/,
  )
  await w.exit(3)
  void $.command.run(watchCommand())
  await w.clock.settle()
  expect(w.servers).toHaveLength(2)
  await w.exit(0)
})

test('the skill starts the watch through its tool', async ($, on) => {
  const w = world(on, [])
  const ran = $.tool.call({
    tool: 'mcp__annotant__watch',
    project: ROOT,
    tool_use_id: 'w1',
  })
  await w.print(READY)
  const { result } = await ran
  expect(result).toMatch(/Annotant is watching \/repo\/web/)
  await w.exit(0)
})

test('registers the tool even when Claude Code refuses the name /annotant', async ($, on) => {
  const w = world(on, [], { refused: 'annotant' })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  expect(w.tools).toEqual(['watch'])
})

test('the skill ends the watch through its tool', async ($, on) => {
  const w = world(on, [])
  await watch($, w)
  const { result } = await $.tool.call({
    tool: 'mcp__annotant__watch',
    stop: true,
    tool_use_id: 'w2',
  })
  expect(result).toMatch(/stopped watching \/repo\/web/)
  await w.exit(0)
})

test('/annotant names the folder it found no project in', async ($, on) => {
  const w = world(on, [])
  const { text } = await $.command.run(watchCommand('api'))
  expect(text).toMatch(/^No \.annotant\.json in api: \/annotant:annotant init/)
  expect(w.servers).toEqual([])
})

test('/annotant stop ends the watch', async ($, on) => {
  const w = world(on, [])
  await watch($, w)
  const { text } = await $.command.run(watchCommand('stop'))
  expect(text).toMatch(/stopped watching \/repo\/web/)
  expect((await $.command.run(watchCommand('stop'))).text).toMatch(
    /not watching any project/,
  )
  await w.exit(0)
})

test('a follow-up waits its turn when three agents already work', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3', 'c4'].map(open))
  await watch($, w)
  await w.print(newLine('c1'))
  w.setState('c1', 'resolved')
  await $.turn.complete(ended('a1', 'Done.'))
  await w.print(newLine('c2'), newLine('c3'), newLine('c4'), followUpLine('c1'))
  // c1's agent finished: resuming it would make a fourth.
  expect(w.sent).toEqual([])

  w.setState('c2', 'resolved')
  await $.turn.complete(ended('a2', 'Done.'))
  await w.clock.settle()
  expect(w.sent).toEqual([
    { to: 'a1', text: expect.stringMatching(/^The reader followed up on comment c1/) },
  ])
  expect(w.spawned).toHaveLength(4)
  await w.exit(0)
})

test('an edit or a stop while the agent starts reaches it once started', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3', 'c4', 'c5'].map(open))
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'), newLine('c3'), newLine('c4'), newLine('c5'))
  // An agent ends: c4's starts, slowly, while the reader edits it.
  w.holdSpawns()
  w.setState('c1', 'resolved')
  await $.turn.complete(ended('a1', 'Done.'))
  await w.clock.settle()
  await w.print(`EDIT c4 route=/ page-level body="make it red"`)
  await w.releaseSpawns()
  expect(w.spawned.map((agent) => agent.name)).toEqual([
    'an-c1',
    'an-c2',
    'an-c3',
    'an-c4',
  ])
  expect(w.sent).toEqual([
    { to: 'a4', text: expect.stringMatching(/^The reader edited comment c4 /) },
  ])

  // c5's starts the same way, and the reader stops it.
  w.holdSpawns()
  w.setState('c2', 'resolved')
  await $.turn.complete(ended('a2', 'Done.'))
  await w.clock.settle()
  await w.print('CANCELLED c5')
  await w.releaseSpawns()
  expect(w.stopped).toEqual(['a5'])
  expect(w.spawned).toHaveLength(5)
  await w.exit(0)
})

test('a comment reopened right after the reader resolved it keeps its agent', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(newLine('c1'))
  w.setComments([{ ...open('c1'), state: 'resolved', events: [{ by: 'reader' }] }])
  await w.print('RESOLVED c1', followUpLine('c1'))
  await w.clock.advance(3_000)
  expect(w.stopped).toEqual([])
  await w.exit(0)
})

test("a message resumes the comment's agent with its hooks, which a reload unloads", async ($, on) => {
  const w = world(on, [titleComment])
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  w.setState('c1', 'asking')
  await $.turn.complete(ended('a1', 'QUESTION: Which title?'))
  w.registered.clear()
  await w.print(followUpLine('c1'))
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])
  expect(w.registered.get('annotant:an-c1')).toEqual(
    expect.objectContaining({
      model: 'haiku',
      hooks: expect.objectContaining({ PreToolUse: expect.any(Array) }),
    }),
  )
  await w.exit(0)
})

test('a reply resumes the agent that finished its turn, whose type the model is not offered', async ($, on) => {
  const w = world(on, [titleComment])
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'))
  w.setState('c1', 'asking')
  await $.turn.complete(ended('a1', 'QUESTION: Which title?'))
  w.classifyAs('hard')
  await w.print(followUpLine('c1'))
  expect(w.spawned.map((agent) => agent.name)).toEqual(['an-c1'])
  // Resumed, it is at work: an edit goes to it too.
  await w.print(`EDIT c1 route=/ page-level body="make it red"`)
  expect(w.sent.map((one) => one.to)).toEqual(['a1', 'a1'])
  expect(w.spawned.map((agent) => agent.name)).toEqual(['an-c1'])
  // Once sent, the model is offered neither the comment's type nor the worker.
  for (const agent of ['annotant:an-c1', 'annotant:worker'])
    expect(await $.agent.offer(offerOf(agent))).toEqual({ isOffered: false })
  await w.exit(0)
})

test('a reload gives the agents at work their hooks again, a resumed one too', async ($, on) => {
  const w = world(on, ['c1', 'c2'].map(open))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  w.classifyAs('trivial')
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'))
  w.setState('c1', 'asking')
  await $.turn.complete(ended('a1', 'QUESTION: Which title?'))
  w.setState('c2', 'resolved')
  await $.turn.complete(ended('a2', 'Done.'))
  await w.print(followUpLine('c1'))
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])

  // /reload-plugins while a1 works on the follow-up: the plugin's agent
  // types go, and the module loads again.
  w.registered.clear()
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await w.clock.settle()
  expect([...w.registered.keys()]).toEqual(['annotant:an-c1'])
  expect(w.registered.get('annotant:an-c1')).toEqual(
    expect.objectContaining({
      model: 'haiku',
      hooks: expect.objectContaining({ PreToolUse: expect.any(Array) }),
    }),
  )
  await w.exit(0)
})

test('a reply the agent missed as it ended its turn goes to it again', async ($, on) => {
  const w = world(on, ['c1', 'c2'].map(open))
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'))
  // The reader answers c1's question while its agent ends its turn.
  await w.print(followUpLine('c1'), followUpLine('c2'))
  expect(w.sent.map((one) => one.to)).toEqual(['a1', 'a2'])

  // c1 still waits for an agent; c2's agent took the reply.
  w.setComments([open('c1'), { ...open('c2'), state: 'working' }])
  await $.turn.complete(ended('a1', 'QUESTION: Which title?'))
  await $.turn.complete(ended('a2', 'QUESTION: Which colour?'))
  await w.clock.settle()
  expect(w.sent.map((one) => one.to)).toEqual(['a1', 'a2', 'a1'])
  expect(w.sent[2]?.text).toMatch(
    /^The reader followed up on comment c1\.\nEach line below starting with (reader-[0-9a-f]{8}) .*\n\1 FOLLOWUP c1 /,
  )

  // Once only: a turn that ends again without taking it never loops.
  await $.turn.complete(ended('a1', 'Done.'))
  await w.clock.settle()
  expect(w.sent.map((one) => one.to)).toEqual(['a1', 'a2', 'a1'])
  await w.exit(0)
})

test('a new comment its agent ended without claiming goes to it again, once, by its id', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(newLine('c1'))
  // It claimed the fence's marker instead, which no comment has.
  await $.turn.complete(ended('a1', 'The claim failed: no comment with that id.'))
  await w.clock.settle()
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])
  expect(w.sent[0]?.text).toMatch(
    /^You ended your turn without claiming comment c1\.\nEach line below starting with (reader-[0-9a-f]{8}) .*\n\1 NEW c1 .*\nClaim it now by its id, c1,/,
  )

  // Once only: a turn that ends again without taking it never loops, and
  // the person hears of it.
  await $.turn.complete(ended('a1', 'Done.'))
  await w.clock.settle()
  expect(w.sent.map((one) => one.to)).toEqual(['a1'])
  expect(w.toasts.at(-1)).toBe(
    "Annotant's agent ended without taking comment c1: follow up on it in the page to start it again.",
  )
  await w.exit(0)
})

test('a comment its agent left working as its turn ended stops, for the reader to send again', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3'].map(open))
  await $.command.run(debugCommand('on'))
  await watch($, w)
  await w.print(newLine('c1'), newLine('c2'), newLine('c3'))
  // c1's agent ends on a summary, c2's asked, c3 was claimed by another agent.
  w.setComments([
    { ...open('c1'), state: 'working', events: working('a1') },
    { ...open('c2'), state: 'asking', events: [{ by: 'agent', state: 'asking' }] },
    { ...open('c3'), state: 'working', events: working('a9') },
  ])
  await $.turn.complete(ended('a1', 'I changed the title.'))
  await $.turn.complete(ended('a2', 'QUESTION: Which colour?'))
  await $.turn.complete(ended('a3', 'Done.'))
  await w.clock.settle()
  expect(w.ended).toEqual([
    ['--comment', 'c1', '--project', ROOT, '--lock-root', ROOT, '--agent', 'a1'],
  ])
  expect(w.file(LOG)).toMatch(
    / a1 c1 turn ended with the comment working: stopped it, the reader can send it again\n/,
  )
  // The server's line for the stop finds no agent to end.
  await w.print('CANCELLED c1')
  expect(w.stopped).toEqual([])
  await w.exit(0)
})

test('an agent that cannot take a message gives way to a new one', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(newLine('c1'))
  w.refuseSends()
  await w.print(`EDIT c1 route=/ page-level body="make it red"`)
  expect(w.spawned.map((agent) => agent.name)).toEqual(['an-c1', 'an-c1'])
  await w.exit(0)
})

test('a server that stops after it started says so', async ($, on) => {
  const w = world(on, [])
  await watch($, w)
  await w.exit(1)
  expect(w.toasts.at(-1)).toMatch(
    /^Annotant stopped watching web: the server exited \(code 1\)\. \/annotant starts it again\.$/,
  )
  // Not watching any more: the command starts a new server.
  const again = $.command.run(watchCommand())
  await w.clock.settle()
  expect(w.servers).toHaveLength(2)
  await w.print(READY)
  await again
  await w.exit(0)
})

test('the skill watches only a project of its session', async ($, on) => {
  const w = world(on, [])
  const ran = await $.tool.call({
    tool: 'mcp__annotant__watch',
    project: '/tmp/elsewhere',
    tool_use_id: 'w2',
  })
  expect(ran.deny ?? ran.text).toMatch(/outside this session's folder and repository/)
  expect(w.servers).toEqual([])
})

test("/annotant in a git worktree watches the main checkout's project", async ($, on) => {
  const w = world(on, [], {
    cwd: '/wt/feature/web/src',
    gitRoot: '/wt/feature',
    mainCheckout: '/repo',
  })
  w.resumesThrough($)
  const answer = $.command.run(watchCommand())
  await w.print(READY)
  expect((await answer).text).toMatch(/watching \/repo\/web/)
  expect(w.servers[0]?.[3]).toBe(ROOT)
  await w.exit(0)
})

test('/annotant status tells the server, the agents at work and the queue in order', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3', 'c4', 'c5'].map(open))
  expect((await $.command.run(watchCommand('status'))).text).toMatch(
    /^Annotant is not watching any project in this session/,
  )
  await watch($, w)
  w.classifyAs('trivial')
  await w.print(newLine('c1'))
  w.classifyAs('hard')
  await w.print(newLine('c2'), newLine('c3'), newLine('c4'), followUpLine('c5'), {
    stderr: 'warning: comments.json rewritten',
  })
  const { text } = await $.command.run(watchCommand('status'))
  expect(text).toBe(
    [
      'Annotant: 3 of 3 agents at work in this session.',
      '',
      '/repo/web: server ready at http://127.0.0.1:4599',
      '  At work:',
      '    c1 "make the title bigger": agent a1 on haiku, for 0 s',
      '    c2 "make the title bigger": agent a2 on opus, for 0 s',
      '    c3 "make the title bigger": agent a3 on opus, for 0 s',
      '  Waiting for a free agent, in order:',
      '    1. c4 "make the title bigger" (new comment)',
      '    2. c5 "make the title bigger" (follow-up)',
      '  Last server error: warning: comments.json rewritten',
    ].join('\n'),
  )
  // The skill asks the same through the tool.
  const { result } = await $.tool.call({
    tool: 'mcp__annotant__watch',
    status: true,
    tool_use_id: 's1',
  })
  expect(result).toBe(text)
  await w.exit(0)
})

test('/annotant status says why a server stopped, and the agents still at work', async ($, on) => {
  const w = world(on, [open('c1')])
  await watch($, w)
  await w.print(newLine('c1'))
  await w.exit(1)
  const { text } = await $.command.run(watchCommand('status'))
  expect(text).toMatch(
    /\/repo\/web: server stopped: the server exited \(code 1\)\. \/annotant starts it again\.\n  At work:\n    c1 "make the title bigger": agent a1 on sonnet, for 0 s$/,
  )
  // Stopping the watch forgets the server that ended.
  await $.command.run(watchCommand('stop'))
  expect((await $.command.run(watchCommand('status'))).text).not.toMatch(/server stopped/)
})

test('/annotant status tells an agent starting, an edit waiting, and a server that failed', async ($, on) => {
  const w = world(on, ['c1', 'c2', 'c3', 'c4'].map(open))
  await watch($, w)
  w.holdSpawns()
  await w.print(newLine('c1'))
  expect((await $.command.run(watchCommand('status'))).text).toMatch(
    /\n  At work:\n    c1 "make the title bigger": agent starting, for 0 s\n/,
  )
  await w.releaseSpawns()
  await w.print(newLine('c2'), newLine('c3'), `EDIT c4 route=/ page-level body="x"`)
  expect((await $.command.run(watchCommand('status'))).text).toMatch(
    /in order:\n    1\. c4 "make the title bigger" \(edit\)$/,
  )
  await w.exit(0)

  // A server that cannot start: its line, not its exit code.
  const again = $.command.run(watchCommand())
  await w.print('PORT_BUSY 4599 is used by another program')
  await again
  await w.exit(3)
  expect((await $.command.run(watchCommand('status'))).text).toMatch(
    /\/repo\/web: server stopped: PORT_BUSY 4599 is used by another program\./,
  )
})

test("tells the person the widget changed the agents' instructions", async ($, on) => {
  const w = world(on, [])
  await watch($, w)
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ instructions: 'Copy is in Canadian French.\nUse Tailwind.' }),
  )
  await w.print('SETTINGS changed')
  // Its start, so a change the person did not make shows.
  expect(w.toasts.at(-1)).toMatch(
    /instructions for the agents of web changed through its server .*: "Copy is in Canadian French\.…"\. The next comments' agents/,
  )

  w.write(`${ROOT}/.annotant.json`, JSON.stringify({}))
  await w.print('SETTINGS changed')
  expect(w.toasts.at(-1)).toMatch(/: none now\./)
  await w.exit(0)
})

test('tells the person the widget changed the models of the agents', async ($, on) => {
  const w = world(on, [])
  await watch($, w)
  w.write(
    `${ROOT}/.annotant.json`,
    JSON.stringify({ models: { model: 'opus', effort: 'high' } }),
  )
  await w.print('SETTINGS models')
  expect(w.toasts.at(-1)).toMatch(
    /models for the agents of web changed through its server .*: opus at high effort for every comment\. The next comments' agents start on them\./,
  )

  w.write(`${ROOT}/.annotant.json`, JSON.stringify({}))
  await w.print('SETTINGS models')
  expect(w.toasts.at(-1)).toMatch(
    /: haiku for trivial, sonnet for standard, opus for hard\./,
  )

  w.write(`${ROOT}/.annotant.json`, '{ not json')
  await w.print('SETTINGS models')
  expect(w.toasts.at(-1)).toMatch(/cannot be read now: .* keep the models last read/)
  await w.exit(0)
})
