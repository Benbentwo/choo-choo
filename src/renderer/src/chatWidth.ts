import { useStore } from './store'

/** The max-width class for the chat column. Everything that lines up with it (composer, remote panels) uses this too. */
export function useChatWidth(): string {
  return useStore((s) => (s.settings.chatWidth === 'full' ? 'max-w-none' : 'max-w-3xl'))
}
