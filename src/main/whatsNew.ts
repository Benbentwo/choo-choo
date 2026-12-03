import { app } from 'electron'
import { availableHighlights, latestHighlights, markSeen, whatsNewOnLaunch, type WhatsNewEntry } from '@shared/whatsNew'
import * as store from './store'

/**
 * Source builds only: pretend to be this version and show its highlights on every launch, without saving
 * anything. For trying the card and recording its GIFs (`CHOO_WHATS_NEW=0.4.1 npm run dev`).
 */
const DEMO_VERSION = app.isPackaged ? undefined : process.env.CHOO_WHATS_NEW || undefined

const version = () => DEMO_VERSION ?? app.getVersion()

let pending: WhatsNewEntry[] | null = null

/** Decided once per launch, after store.load(): later calls (a renderer reload) get the same answer. */
function decide(): WhatsNewEntry[] {
  if (pending) return pending
  if (DEMO_VERSION) return (pending = latestHighlights(DEMO_VERSION))
  const s = store.get()
  const r = whatsNewOnLaunch(s, version(), { fresh: store.freshInstall(), enabled: s.settings.showWhatsNew })
  if (r.save) {
    Object.assign(s, r.save)
    store.save()
  }
  return (pending = r.pending)
}

export function whatsNew(): { pending: WhatsNewEntry[]; recent: WhatsNewEntry[]; all: WhatsNewEntry[] } {
  return { pending: decide(), recent: latestHighlights(version()), all: availableHighlights(version()) }
}

export function seen(ids: string[]) {
  pending = []
  if (DEMO_VERSION) return
  const s = store.get()
  Object.assign(s, markSeen(s, version(), ids.map((id) => ({ id }))))
  store.save()
}
