/**
 * Editing a file in a tab (docs/prd/file-editing.md). The editor keeps `base`: the text on disk the last
 * time it read or saved the file. Every save only goes through if the disk still holds `base`, so an edit
 * never silently overwrites what the agent (or anything else) wrote in the meantime.
 */

/** Quiet time after the last keystroke before an edit is saved. */
export const AUTOSAVE_MS = 700

/** How often an open editor looks at the file on disk for changes made by someone else. */
export const DISK_POLL_MS = 1500

/**
 * What to do when the file on disk is `disk`. `reload`: the person has no unsaved edits, so the editor
 * takes the new text. `conflict`: both sides changed; the person picks one. `none`: nothing changed.
 */
export function onDiskChange(doc: string, base: string | null, disk: string | null): 'none' | 'reload' | 'conflict' {
  if (disk === base) return 'none'
  if (doc === base && disk !== null) return 'reload'
  return 'conflict'
}

/** Words for the save status shown next to the file name. */
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'error'

export function statusLabel(s: SaveStatus): string {
  switch (s) {
    case 'saved':
      return 'Saved'
    case 'unsaved':
      return 'Edited'
    case 'saving':
      return 'Saving…'
    case 'conflict':
      return 'Changed on disk'
    case 'error':
      return 'Not saved'
  }
}
