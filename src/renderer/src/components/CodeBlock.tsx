import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { Components } from 'react-markdown'
import type { Parser } from '@lezer/common'
import remarkGfm from 'remark-gfm'
import type { TerminalRun } from '@shared/types'
import { detectCommand } from '@shared/runInTerminal'
import { IconCheck, IconCopy, IconPlay } from '../icons'
import { ChatLink } from './GithubLink'
import { terminalForRun } from './BottomPanel'
import { useLatestRun } from '../terminalRuns'
import { reportError } from '../store'
import { highlightLines, parserForLang } from '../syntax'

/**
 * Set around Claude's own messages in a workspace chat. Only there do command blocks get Run;
 * tool output, plans, review drafts and diffs share these components but never run anything.
 */
export const RunContext = createContext<{ chatId: string; workspaceId: string; itemId: string } | null>(null)

interface HastNode {
  type?: string
  tagName?: string
  value?: string
  properties?: { className?: unknown }
  children?: HastNode[]
}

const textOf = (n: HastNode | undefined): string => (!n ? '' : n.type === 'text' ? (n.value ?? '') : (n.children ?? []).map(textOf).join(''))

/** The language and text of the `<code>` inside a `<pre>`. */
function codeOf(node: HastNode | undefined): { lang?: string; text: string } | null {
  const code = node?.children?.find((c) => c.tagName === 'code')
  if (!code) return null
  const cls = code.properties?.className
  const list = Array.isArray(cls) ? cls.map(String) : typeof cls === 'string' ? cls.split(' ') : []
  const lang = list.find((c) => c.startsWith('language-'))?.slice('language-'.length)
  return { lang, text: textOf(code) }
}

/** A Markdown code block with a faint copy button in its top-right corner, and Run for Claude's commands. */
function CodeBlock(props: ComponentProps<'pre'>) {
  const ref = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)
  const { node, ...rest } = props as ComponentProps<'pre'> & { node?: HastNode }
  const runCtx = useContext(RunContext)
  const code = runCtx ? codeOf(node) : null
  const detected = useMemo(() => (code ? detectCommand(code.lang, code.text) : null), [code?.lang, code?.text])
  const copy = () => {
    void navigator.clipboard.writeText(ref.current?.textContent ?? '').then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="group/code relative">
      {/* Room on the right so Run and Copy don't sit on top of a long first line. */}
      <pre ref={ref} {...rest} style={detected ? { ...rest.style, paddingRight: '7.5rem' } : rest.style} />
      <div className="absolute top-2 right-2 flex items-center gap-1">
        {runCtx && detected && <RunButton ctx={runCtx} command={detected.command} />}
        <button
          title={copied ? 'Copied' : 'Copy'}
          onClick={copy}
          className="rounded-md border border-line bg-panel/80 p-1 text-faint opacity-50 backdrop-blur-sm transition-opacity group-hover/code:opacity-100 hover:text-fg"
        >
          {copied ? <IconCheck width={13} height={13} className="text-add" /> : <IconCopy width={13} height={13} />}
        </button>
      </div>
      {runCtx && detected && <RunStatus ctx={runCtx} command={detected.command} />}
    </div>
  )
}

function RunButton({ ctx, command }: { ctx: { chatId: string; workspaceId: string; itemId: string }; command: string }) {
  const run = useLatestRun(ctx.itemId, command)
  const [starting, setStarting] = useState(false)
  const running = run?.status === 'running'
  const go = async () => {
    setStarting(true)
    try {
      const terminalId = await terminalForRun(ctx.workspaceId)
      await window.api.terminalRun({ terminalId, workspaceId: ctx.workspaceId, chatId: ctx.chatId, itemId: ctx.itemId, command })
    } catch (e) {
      reportError(e)
    } finally {
      setStarting(false)
    }
  }
  return (
    <button
      title={running ? 'Running in the terminal' : 'Run in the workspace terminal. The output goes back to Claude.'}
      disabled={running || starting}
      onClick={() => void go()}
      className="flex items-center gap-1 rounded-md border border-line bg-panel/80 px-1.5 py-0.5 text-[11px] text-muted backdrop-blur-sm hover:text-fg disabled:opacity-60"
    >
      <IconPlay width={10} height={10} /> {run && !running ? 'Run again' : 'Run'}
    </button>
  )
}

function statusText(r: TerminalRun): string {
  const sent = r.sent ? ' · output sent to Claude' : r.error ? ` · couldn't send: ${r.error}` : ''
  switch (r.status) {
    case 'running':
      return 'Running in the terminal…'
    case 'done':
      return `Exit ${r.exitCode ?? '?'}${sent}`
    case 'interrupted':
      return `Stopped with Ctrl-C${sent}`
    case 'detached':
      return `Still running · output so far${sent}`
    case 'closed':
      return `Terminal closed${sent}`
  }
}

function RunStatus({ ctx, command }: { ctx: { itemId: string }; command: string }) {
  const run = useLatestRun(ctx.itemId, command)
  if (!run) return null
  const bad = (run.status === 'done' && run.exitCode !== 0) || !!run.error
  return (
    <div className="-mt-1 mb-2 flex items-center gap-2 text-[11px] text-faint">
      {run.status === 'running' && <span className="h-2 w-2 animate-spin rounded-full border-2 border-faint border-t-fg" />}
      <span className={bad ? 'text-del' : run.status === 'done' ? 'text-add' : ''}>{statusText(run)}</span>
      {run.status === 'running' && (
        <button className="underline hover:text-fg" title="Stop waiting and send the output so far to Claude. The command keeps running." onClick={() => void window.api.terminalRunDetach(run.id)}>
          Send output so far
        </button>
      )}
    </div>
  )
}

/** A fenced code block's <code>, colored with Lezer once the language loads (inline code passes straight through). */
export function HighlightedCode(props: ComponentProps<'code'> & { node?: unknown }) {
  const { node: _node, className, children, ...rest } = props
  const lang = /language-([\w+#.-]+)/.exec(className ?? '')?.[1]
  const [parser, setParser] = useState<Parser | null>(null)
  useEffect(() => {
    let live = true
    setParser(null)
    if (lang) void parserForLang(lang).then((p) => live && setParser(p))
    return () => {
      live = false
    }
  }, [lang])
  const text = typeof children === 'string' ? children.replace(/\n$/, '') : null
  const rendered = useMemo(() => {
    if (!parser || text === null) return null
    const lines = text.split('\n')
    const toks = highlightLines(text, parser)
    return lines.map((l, i) => {
      const parts: ReactNode[] = []
      let at = 0
      for (const t of toks[i]) {
        if (t.from > at) parts.push(l.slice(at, t.from))
        parts.push(
          <span key={t.from} className={t.cls}>
            {l.slice(t.from, t.to)}
          </span>
        )
        at = t.to
      }
      if (at < l.length) parts.push(l.slice(at))
      return (
        <span key={i}>
          {parts}
          {i < lines.length - 1 ? '\n' : ''}
        </span>
      )
    })
  }, [parser, text])
  if (!rendered)
    return (
      <code className={className} {...rest}>
        {children}
      </code>
    )
  return (
    <code className={className} {...rest}>
      {rendered}
    </code>
  )
}

/** Stable plugin list shared by ReactMarkdown call sites so remark doesn't rebuild its pipeline per render. */
export const REMARK_PLUGINS = [remarkGfm]

/** Shared react-markdown overrides for chat text: code blocks get syntax highlighting + copy button, GitHub links a pill and hover card. */
export const MARKDOWN_COMPONENTS: Components = { pre: CodeBlock, code: HighlightedCode, a: ChatLink }
