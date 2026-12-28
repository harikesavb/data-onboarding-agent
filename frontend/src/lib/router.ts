import { useEffect, useState } from 'react'

// Minimal hash router: #/accounts/northwind-retail/sources/pos_export
export function currentPath(): string[] {
  return window.location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent)
}

export function useRoute(): string[] {
  const [path, setPath] = useState(currentPath)
  useEffect(() => {
    const on = () => setPath(currentPath())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return path
}

export function navigate(to: string) {
  window.location.hash = to.startsWith('/') ? to : `/${to}`
}

export function href(to: string) {
  return `#${to.startsWith('/') ? to : `/${to}`}`
}
