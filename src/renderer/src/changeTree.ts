/** A folder or file in the Changes tab's tree view. */
export interface ChangeNode<T> {
  /** Shown label: a file name, or a folder path with single-folder chains joined ("docs/adr"), as on GitHub. */
  name: string
  /** Full path from the repo root; folders have no trailing slash. */
  path: string
  /** The file's change; unset on folders. */
  item?: T
  children?: ChangeNode<T>[]
}

/** Groups changed files into folders, folders first then files, each sorted by name. */
export function changeTree<T extends { path: string }>(items: T[]): ChangeNode<T>[] {
  type Raw = { name: string; path: string; item?: T; dirs: Map<string, Raw>; files: Raw[] }
  const root: Raw = { name: '', path: '', dirs: new Map(), files: [] }
  for (const it of items) {
    const parts = it.path.split('/')
    let cur = root
    for (let i = 0; i < parts.length - 1; i++) {
      let next = cur.dirs.get(parts[i])
      if (!next) {
        next = { name: parts[i], path: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: [] }
        cur.dirs.set(parts[i], next)
      }
      cur = next
    }
    cur.files.push({ name: parts[parts.length - 1], path: it.path, item: it, dirs: new Map(), files: [] })
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  const convert = (n: Raw): ChangeNode<T>[] => [
    ...[...n.dirs.values()].sort(byName).map((d) => {
      // A folder holding only one folder folds into it: "docs" + "adr" shows as "docs/adr".
      let name = d.name
      while (d.files.length === 0 && d.dirs.size === 1) {
        d = [...d.dirs.values()][0]
        name += '/' + d.name
      }
      return { name, path: d.path, children: convert(d) }
    }),
    ...n.files.sort(byName).map((f) => ({ name: f.name, path: f.path, item: f.item }))
  ]
  return convert(root)
}
