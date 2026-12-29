/**
 * What the real Antigravity CLI accepts, from `agy --help` and `agy models` on agy 1.6.4, plus the
 * settings.json keys and values in Google's CLI reference (antigravity.google/docs/cli/reference).
 * checkAgy returns a problem for anything else, so a guessed flag, value or model fails a test
 * instead of failing on someone's computer. Update it from a newer `agy --help` when agy changes.
 */
const VALUE_FLAGS: Record<string, readonly string[] | null> = {
  '--add-dir': null,
  '--agent': null,
  '--conversation': null,
  '--effort': ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
  '--hub-port': null,
  '--input-format': ['text', 'stream-json'],
  '--json-schema': null,
  '--log-file': null,
  '--mode': ['accept-edits', 'auto', 'plan'],
  '--model': null,
  '--output-format': ['text', 'json', 'stream-json'],
  '--print-timeout': null,
  '--project': null,
  '--settings': null,
  '-p': null,
  '--print': null,
  '--prompt': null,
  '-r': null,
  '--resume': null
}
const BOOL_FLAGS = ['-c', '--continue', '--dangerously-skip-permissions', '--disable-slash-commands', '--hub', '--new-project', '--no-server', '--remote-agent', '--remote-control', '--sandbox', '--server']

export const AGY_MODELS = [
  'gemini-4-neon-high', 'gemini-4-neon-xhigh', 'gemini-4-neon-medium', 'gemini-4-neon-low',
  'gemini-4-carbon-medium', 'gemini-4-carbon-high', 'gemini-4-carbon-low',
  'gemini-helium-high', 'gemini-helium-xhigh', 'gemini-helium-medium', 'gemini-helium-low',
  'gemini-4-hydrogen-high', 'gemini-4-hydrogen-xhigh', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-low',
  'gemini-pro-orchestrator-neon', 'gemini-pro-orchestrator',
  'claude-opus-5-5-low', 'claude-opus-5-5-medium', 'claude-opus-5-5-high',
  'claude-sonnet-5-5-low', 'claude-sonnet-5-5-medium', 'claude-sonnet-5-5-high'
]

const SETTINGS: Record<string, (v: unknown) => boolean> = {
  agentMode: (v) => ['', 'accept-edits', 'auto', 'plan'].includes(v as string),
  toolPermission: (v) => ['request-review', 'proceed-in-sandbox', 'always-proceed', 'strict'].includes(v as string),
  trustedWorkspaces: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
  permissions: (v) => {
    if (!v || typeof v !== 'object') return false
    const rule = /^(read_file|write_file|read_url|execute_url|command|unsandboxed|mcp)\(.+\)$/
    return Object.entries(v).every(([k, list]) => ['allow', 'ask', 'deny'].includes(k) && Array.isArray(list) && list.every((r) => typeof r === 'string' && rule.test(r)))
  },
  model: (v) => typeof v === 'string',
  modelProvider: (v) => v === '' || v === 'gemini'
}

export function checkAgy(args: string[]): string[] {
  const problems: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (BOOL_FLAGS.includes(a)) continue
    if (!(a in VALUE_FLAGS)) {
      problems.push(`unknown flag ${a}`)
      continue
    }
    const v = args[++i]
    if (v === undefined) {
      problems.push(`${a} needs a value`)
      continue
    }
    const allowed = VALUE_FLAGS[a]
    if (allowed && !allowed.includes(v)) problems.push(`${a}: ${v} is not one of ${allowed.join(', ')}`)
    if (a === '--model' && !AGY_MODELS.includes(v)) problems.push(`--model ${v} is not in agy models`)
    if (a === '--settings') {
      let s: Record<string, unknown>
      try {
        s = JSON.parse(v)
      } catch {
        problems.push('--settings is not JSON')
        continue
      }
      for (const [k, val] of Object.entries(s)) {
        if (!(k in SETTINGS)) problems.push(`unknown setting ${k}`)
        else if (!SETTINGS[k](val)) problems.push(`setting ${k}: bad value ${JSON.stringify(val)}`)
      }
    }
  }
  return problems
}
