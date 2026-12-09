import { useEffect } from 'react'

/**
 * While `active`, registers a `beforeunload` listener that asks the browser
 * to show its "leave site?" prompt (tab close / refresh / external nav).
 * In-app route changes are a separate concern (`useBlocker`).
 */
export function useBeforeUnloadGuard(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [active])
}
