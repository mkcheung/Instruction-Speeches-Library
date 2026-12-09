import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useBeforeUnloadGuard } from './useBeforeUnloadGuard'

function beforeUnloadListeners(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.filter(([type]) => type === 'beforeunload').map(([, listener]) => listener)
}

describe('useBeforeUnloadGuard', () => {
  afterEach(() => vi.restoreAllMocks())

  it('does not attach a listener while inactive', () => {
    const add = vi.spyOn(window, 'addEventListener')
    renderHook(() => useBeforeUnloadGuard(false))
    expect(beforeUnloadListeners(add)).toHaveLength(0)
  })

  it('prevents unload and sets returnValue while active', () => {
    const add = vi.spyOn(window, 'addEventListener')
    renderHook(() => useBeforeUnloadGuard(true))
    const [listener] = beforeUnloadListeners(add)
    // jsdom's Event.returnValue is the legacy boolean, so call the listener
    // with a stand-in event to observe the string assignment browsers need.
    const event = { preventDefault: vi.fn(), returnValue: 'unset' }
    ;(listener as (e: unknown) => void)(event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(event.returnValue).toBe('')
  })

  it('detaches the same listener when it becomes inactive', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const { rerender } = renderHook(({ active }) => useBeforeUnloadGuard(active), { initialProps: { active: true } })
    const [listener] = beforeUnloadListeners(add)
    expect(listener).toBeTypeOf('function')

    rerender({ active: false })
    expect(beforeUnloadListeners(remove)).toEqual([listener])

    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent
    const preventDefault = vi.spyOn(event, 'preventDefault')
    window.dispatchEvent(event)
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('detaches the listener on unmount', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = renderHook(() => useBeforeUnloadGuard(true))
    const [listener] = beforeUnloadListeners(add)
    unmount()
    expect(beforeUnloadListeners(remove)).toEqual([listener])
  })
})
