import { useEffect, useState } from 'react'

const preference = 'agentguard-theme'

export default function ThemeSwitch() {
  const [theme, setTheme] = useState(() => localStorage.getItem(preference))
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  )

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    media?.addEventListener('change', update)
    return () => media?.removeEventListener('change', update)
  }, [])

  const dark = theme ? theme === 'dark' : systemDark
  const next = dark ? 'light' : 'dark'
  const label = 'Switch to ' + next + ' theme'
  return (
    <button
      className="theme-switch"
      aria-label={label}
      title={label}
      onClick={() => {
        localStorage.setItem(preference, next)
        document.documentElement.style.colorScheme = next
        setTheme(next)
      }}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
          </>
        ) : (
          <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />
        )}
      </svg>
    </button>
  )
}
