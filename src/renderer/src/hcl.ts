import { StreamLanguage, type StreamParser } from '@codemirror/language'

/**
 * Terraform / HCL, which `@codemirror/language-data` doesn't include. A small stream tokenizer:
 * comments, strings with `${…}` interpolation, heredocs, numbers, block types, attribute names.
 */
interface State {
  /** Open `"…"` strings and `${…}` interpolations, innermost last. A number counts open braces. */
  stack: ('str' | number)[]
  /** The terminator of the heredoc being read, if any. */
  heredoc: string | null
  /** Inside a block comment. */
  comment: boolean
}

const KEYWORDS = new Set(['for', 'in', 'if', 'else', 'endif', 'endfor', 'dynamic', 'content'])
const ATOMS = new Set(['true', 'false', 'null'])
const BLOCKS = new Set(['resource', 'data', 'variable', 'output', 'locals', 'module', 'provider', 'terraform', 'moved', 'import', 'check', 'removed'])

function inString(stream: Parameters<StreamParser<State>['token']>[0], state: State): string {
  while (!stream.eol()) {
    if (stream.match('${') || stream.match('%{')) {
      state.stack.push(0)
      return 'string'
    }
    const ch = stream.next()
    if (ch === '\\') stream.next()
    else if (ch === '"') {
      state.stack.pop()
      return 'string'
    }
  }
  return 'string'
}

export const hclParser: StreamParser<State> = {
  name: 'hcl',
  startState: () => ({ stack: [], heredoc: null, comment: false }),
  copyState: (s) => ({ stack: [...s.stack], heredoc: s.heredoc, comment: s.comment }),
  token(stream, state) {
    if (state.comment) {
      if (stream.skipTo('*/')) {
        stream.pos += 2
        state.comment = false
      } else stream.skipToEnd()
      return 'comment'
    }
    if (state.heredoc !== null) {
      if (stream.sol() && stream.string.trim() === state.heredoc) {
        stream.skipToEnd()
        state.heredoc = null
      } else stream.skipToEnd()
      return 'string'
    }
    const top = state.stack[state.stack.length - 1]
    if (top === 'str') return inString(stream, state)
    if (stream.eatSpace()) return null
    if (stream.match('#') || stream.match('//')) {
      stream.skipToEnd()
      return 'comment'
    }
    if (stream.match('/*')) {
      state.comment = true
      return 'comment'
    }
    const heredoc = stream.match(/^<<-?\s*([A-Za-z_][\w-]*)\s*$/) as RegExpMatchArray | null
    if (heredoc) {
      state.heredoc = heredoc[1]
      return 'string'
    }
    if (stream.eat('"')) {
      state.stack.push('str')
      return inString(stream, state)
    }
    if (typeof top === 'number') {
      if (stream.eat('{')) {
        state.stack[state.stack.length - 1] = top + 1
        return null
      }
      if (stream.eat('}')) {
        if (top === 0) {
          state.stack.pop()
          return 'string'
        }
        state.stack[state.stack.length - 1] = top - 1
        return null
      }
    }
    if (stream.match(/^\d+(\.\d+)?([eE][+-]?\d+)?/)) return 'number'
    const word = stream.match(/^[A-Za-z_][\w-]*/) as RegExpMatchArray | null
    if (word) {
      const w = word[0]
      if (ATOMS.has(w)) return 'atom'
      if (KEYWORDS.has(w)) return 'keyword'
      if (stream.match(/^\s*\(/, false)) return 'variableName.function'
      // A name before `=` (not `==`) is an attribute; at the start of a line before a label or `{`, a block type.
      if (stream.match(/^\s*=(?!=)/, false)) return 'propertyName'
      if (BLOCKS.has(w) && stream.string.slice(0, stream.start).trim() === '') return 'keyword'
      if (stream.match(/^\s*("|\{)/, false) && stream.string.slice(0, stream.start).trim() === '') return 'typeName'
      return 'variableName'
    }
    stream.next()
    return null
  },
  languageData: { commentTokens: { line: '#', block: { open: '/*', close: '*/' } } }
}

/** File names and fence languages that mean HCL. */
export const isHclFile = (name: string): boolean => /\.(tf|tfvars|hcl)$/i.test(name)
export const isHclLang = (lang: string): boolean => ['hcl', 'terraform', 'tf', 'tfvars'].includes(lang.toLowerCase())

let lang: StreamLanguage<State> | null = null
/** The HCL parser, made on first use. */
export const hclLanguage = (): StreamLanguage<State> => (lang ??= StreamLanguage.define(hclParser))
