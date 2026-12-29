/**
 * Other apps on this computer (Settings › Integrations › Claude Duet › Other apps, experimental):
 * an MCP client such as Antigravity gets the dispatcher's tools, with the same repo list and
 * ask-first rule, plus the project memory with a version check. Served by the local tool server
 * (main/localMcp.ts) through a bridge the app starts; nothing listens on a network port.
 * See docs/prd/gemini-orchestrator.md.
 */
import { callTool, OUTSIDE_CALLER, TOOLS, type DuetHost } from '@shared/duet'
import { errorResult, OUTSIDE_SERVER, type LocalTool, type Toolset } from '@shared/localMcp'
import { memoryHash } from '@shared/usageSavings'
import * as store from './store'
import { groupScope, MEMORY_LIMIT, readMemory, writeMemory } from './orchestrator'

const str = { type: 'string' }

export const MEMORY_TOOLS: LocalTool[] = [
  {
    name: 'read_memory',
    description: "Read a project's shared memory file (the one its project chat, threads and workspaces use) and its version.",
    inputSchema: { type: 'object', properties: { project: { ...str, description: 'Project name or id from overview.' } }, required: ['project'], additionalProperties: false }
  },
  {
    name: 'update_memory',
    description:
      "Replace a project's memory file. Pass the version read_memory gave you: if someone saved since, nothing is written and you get the current file to merge your change into.",
    inputSchema: {
      type: 'object',
      properties: {
        project: { ...str, description: 'Project name or id from overview.' },
        content: { ...str, description: `The whole new file, at most ${MEMORY_LIMIT.toLocaleString('en-US')} characters.` },
        version: { ...str, description: 'The version from read_memory.' }
      },
      required: ['project', 'content', 'version'],
      additionalProperties: false
    }
  }
]

const text = (t: string) => ({ content: [{ type: 'text', text: t }] })

export function outsideToolset(host: DuetHost): Toolset {
  const project = (name: unknown) => {
    const list = host.overview().projects
    const n = typeof name === 'string' ? name.trim() : ''
    const p = list.find((x) => x.id === n || x.name === n) ?? list.find((x) => x.name.toLowerCase() === n.toLowerCase())
    if (!p) throw new Error(`No project "${n}" that you may use. Use one of ${list.map((x) => x.name).join(', ') || 'none'}.`)
    const s = store.get()
    const group = s.groups?.find((g) => g.id === p.id)
    if (!group) throw new Error(`No project "${n}".`)
    return groupScope(group, s.repos)
  }
  return {
    name: OUTSIDE_SERVER,
    instructions: "Hands work to Choo Choo's projects, threads and workspaces on this computer and reads or updates project memory. Call overview first.",
    tools: () => [...TOOLS, ...MEMORY_TOOLS] as LocalTool[],
    call: async (name, args) => {
      if (name === 'read_memory') {
        const scope = project(args.project)
        const memory = readMemory(scope)
        return text(JSON.stringify({ project: scope.name, version: memoryHash(memory), content: memory }, null, 2))
      }
      if (name === 'update_memory') {
        const scope = project(args.project)
        const content = typeof args.content === 'string' ? args.content : ''
        if (!content.trim()) return errorResult('content is required.')
        if (content.length > MEMORY_LIMIT) return errorResult(`content is too long (${MEMORY_LIMIT.toLocaleString('en-US')} characters at most).`)
        const current = readMemory(scope)
        if (memoryHash(current) !== args.version)
          return errorResult(
            `Not saved: the memory changed since that version. Merge your change into this one and call update_memory again.\n\n${JSON.stringify({ version: memoryHash(current), content: current }, null, 2)}`
          )
        if (host.settings().askFirst && !(await host.approve({ title: `${OUTSIDE_CALLER.name} wants to update the memory of ${scope.name}`, detail: content.slice(0, 1200) })))
          return errorResult('The person declined this in Choo Choo. Tell them, and ask what to do instead.')
        writeMemory(scope, content)
        return text(JSON.stringify({ saved: true, version: memoryHash(content) }))
      }
      return callTool(host, name, args, OUTSIDE_CALLER)
    }
  }
}
