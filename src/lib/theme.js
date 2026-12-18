// Light / dark theme. Bulma 1 switches themes with <html data-theme="light|dark">.
// With nothing saved, the device setting (prefers-color-scheme) decides.
export const THEME_KEY = 'officeMix.theme'

export function storedTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY)
    return t === 'light' || t === 'dark' ? t : null
  } catch {
    return null
  }
}

export function systemTheme() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function currentTheme() {
  return storedTheme() ?? systemTheme()
}

// Apply the saved choice (or the device setting) to the page.
export function applyTheme(theme = currentTheme()) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  return theme
}

// Flip, remember and apply. Returns the new theme.
export function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem(THEME_KEY, next)
  } catch { /* private mode: still applies for this visit */ }
  return applyTheme(next)
}
