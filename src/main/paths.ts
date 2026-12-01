import path from 'node:path'

/**
 * Path checks that hold on Windows too: `C:\…` paths, `\` separators and case-insensitive drives
 * and folders. On macOS and Linux they behave as the plain POSIX checks did.
 */

type Platform = NodeJS.Platform | string

const lib = (platform: Platform) => (platform === 'win32' ? path.win32 : path.posix)

/** True when `p` is `root` or inside it. Compares case-insensitively on Windows. */
export function isInside(root: string, p: string, platform: Platform = process.platform): boolean {
  if (!root || !p) return false
  const P = lib(platform)
  const win = platform === 'win32'
  const a = win ? P.resolve(root).toLowerCase() : P.resolve(root)
  const b = win ? P.resolve(p).toLowerCase() : P.resolve(p)
  const rel = P.relative(a, b)
  return rel === '' || (!rel.startsWith('..') && !P.isAbsolute(rel))
}

/** Expands a leading `~` (alone, or followed by `/`, or `\` on Windows) to `home`. */
export function expandHome(p: string, home: string, platform: Platform = process.platform): string {
  const re = platform === 'win32' ? /^~(?=$|[\\/])/ : /^~(?=$|\/)/
  return p.replace(re, home)
}
