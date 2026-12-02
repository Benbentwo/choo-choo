import { useEffect, useState } from 'react'
import type { IntegrationId, IntegrationStatus, Settings } from '@shared/types'
import { reportError, useStore } from '../store'

/** Settings → Integrations: one row per service, each signed in through the browser (OAuth). */
export function IntegrationsSettings() {
  const list = useIntegrations()
  const notionTools = useStore((s) => s.settings.notionAgentTools)
  const slackTools = useStore((s) => s.settings.slackAgentTools)
  const slackClientId = useStore((s) => s.settings.slackClientId)
  const save = async (patch: Partial<Settings>) => {
    useStore.getState().set({ settings: await window.api.saveSettings(patch) })
    list.refresh()
  }
  const [busy, setBusy] = useState<IntegrationId | null>(null)
  const connect = async (id: IntegrationId) => {
    setBusy(id)
    try {
      await window.api.connectIntegration(id)
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(null)
      list.refresh()
    }
  }
  const disconnect = async (id: IntegrationId) => {
    await window.api.disconnectIntegration(id).catch(reportError)
    list.refresh()
  }
  if (!list.items) return <div className="px-5 py-4 text-[12px] text-faint">Loading…</div>
  return (
    <div>
      {list.items.map((i) => (
        <div key={i.id} className="flex items-start gap-4 border-b border-line px-5 py-3.5 last:border-0">
          <div className="flex-1">
            <div className="flex items-center gap-2">
              {i.label}
              {i.connected && <span className="rounded bg-raised px-1.5 py-px text-[11px] text-muted">Connected</span>}
            </div>
            <div className="mt-0.5 text-[12px] text-faint">{i.connected && i.account ? `Signed in as ${i.account}.` : i.description}</div>
            {busy === i.id && <div className="mt-1 text-[12px] text-muted">Finish signing in in your browser…</div>}
            {!i.configured && !i.connected && i.id !== 'slack' && <div className="mt-1 text-[12px] text-faint">Sign-in isn't available in this build yet.</div>}
            {i.id === 'notion' && i.connected && (
              <label className="mt-2 flex items-center gap-2 text-[12px] text-muted">
                <input
                  type="checkbox"
                  checked={notionTools}
                  onChange={async (e) => useStore.getState().set({ settings: await window.api.saveSettings({ notionAgentTools: e.target.checked }) })}
                />
                Give agents Notion tools (search, read and edit pages)
              </label>
            )}
            {i.id === 'slack' && i.connected && (
              <label className="mt-2 flex items-center gap-2 text-[12px] text-muted">
                <input type="checkbox" checked={slackTools} onChange={(e) => void save({ slackAgentTools: e.target.checked })} />
                Give agents Slack tools (search and read messages and threads)
              </label>
            )}
            {i.id === 'slack' && !i.connected && <SlackClientId value={slackClientId} onSave={(v) => void save({ slackClientId: v })} />}
          </div>
          <div className="shrink-0">
            {i.connected ? (
              <button className="rounded-md border border-line px-2.5 py-1 text-muted hover:bg-hover hover:text-fg" onClick={() => void disconnect(i.id)}>
                Sign out
              </button>
            ) : (
              <button
                disabled={!i.configured || busy === i.id}
                className="rounded-md bg-fg px-2.5 py-1 font-medium text-bg disabled:opacity-50"
                onClick={() => void connect(i.id)}
              >
                {busy === i.id ? 'Waiting…' : `Sign in to ${i.label}`}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

export function useIntegrations() {
  const [items, setItems] = useState<IntegrationStatus[] | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => window.api.onStateChanged(() => setTick((t) => t + 1)), [])
  useEffect(() => {
    let live = true
    void window.api.listIntegrations().then((r) => live && setItems(r))
    return () => {
      live = false
    }
  }, [tick])
  return { items, refresh: () => setTick((t) => t + 1) }
}

/**
 * Slack has no dynamic client registration, so sign-in needs a Slack app (docs/slack-app.md). A build
 * can ship one; otherwise a workspace admin creates one and people paste its client ID here. A client
 * ID is public (the app uses PKCE, with no secret), so this is not a pasted token.
 */
function SlackClientId({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <div className="mt-2 text-[12px] text-muted">
      <div>Slack app client ID</div>
      <div className="mt-1 flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft.trim() !== value && onSave(draft.trim())}
          onKeyDown={(e) => e.key === 'Enter' && onSave(draft.trim())}
          placeholder="Uses this build's Slack app when empty"
          className="w-64 rounded border border-line bg-transparent px-2 py-1 outline-none placeholder:text-faint"
        />
      </div>
      <div className="mt-1 text-faint">From your workspace's Slack app with PKCE on. See docs/slack-app.md in the Choo Choo repo.</div>
    </div>
  )
}
