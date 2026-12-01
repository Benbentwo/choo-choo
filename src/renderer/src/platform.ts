// The app's platform, from preload. Stand-ins without it (tests, browser previews) count as macOS.
export const isMac = (): boolean => ((typeof window === 'undefined' ? undefined : window.api?.platform) ?? 'darwin') === 'darwin'

/** Room for the macOS window buttons before a title bar's first button when the sidebar is hidden. Nothing elsewhere. */
export const lightsGap = (): string => (isMac() ? 'ml-[72px]' : '')
