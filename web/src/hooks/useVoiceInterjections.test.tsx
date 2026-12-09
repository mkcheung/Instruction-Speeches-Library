import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const loadAudio = vi.hoisted(() => vi.fn())
vi.mock('@/features/annotation/annotationApi', () => ({
  useLazyGetVoiceAudioUrlQuery: () => [loadAudio],
}))

import { useVoiceInterjections } from '@/hooks/useVoiceInterjections'
import { FakeAudio, playableVideo, restoreVoiceAudio, stubVoiceAudio, tick } from '@/test/voiceAudio'
import { deferred } from '@/test/fetchStub'
import { voiceNote as voice } from '@/test/voiceFixtures'

describe('useVoiceInterjections', () => {
  beforeEach(() => stubVoiceAudio(loadAudio))
  afterEach(restoreVoiceAudio)

  it('queues every note crossed in one tick and resumes after the final ended event', async () => {
    const video = playableVideo()
    const { result } = renderHook(() =>
      useVoiceInterjections({
        speechId: 1,
        videoEl: video,
        notes: [voice('1', 0.1), voice('2', 0.2)],
        audioEnabled: true,
        resetKey: 9,
      }),
    )

    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 0.25
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(FakeAudio.instances).toHaveLength(1))
    expect(video.pause).toHaveBeenCalled()
    act(() => FakeAudio.instances[0].onended?.())
    await waitFor(() => expect(FakeAudio.instances).toHaveLength(2))
    expect(video.play).not.toHaveBeenCalled()
    act(() => FakeAudio.instances[1].onended?.())
    await waitFor(() => expect(video.play).toHaveBeenCalledTimes(1))
    expect(result.current.current).toBeNull()
  })

  it('resumes the video when audio.play rejects', async () => {
    const video = playableVideo()
    class RejectingAudio extends FakeAudio {
      override play = vi.fn(async () => Promise.reject(new Error('blocked')))
    }
    vi.stubGlobal('Audio', RejectingAudio)
    renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(video.play).toHaveBeenCalledTimes(1))
  })

  it('Skip clears the queue and resumes immediately', async () => {
    const video = playableVideo()
    const { result } = renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(result.current.current?.id).toBe('1'))
    act(() => result.current.skip())
    expect(video.play).toHaveBeenCalledTimes(1)
    expect(result.current.current).toBeNull()
  })

  it('a manual commentary pause suppresses auto-resume when the note later ends', async () => {
    const video = playableVideo()
    const { result } = renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(result.current.state).toBe('playing'))
    act(() => result.current.pauseCommentary())
    await act(async () => result.current.resumeCommentary())
    act(() => FakeAudio.instances[0].onended?.())
    await waitFor(() => expect(result.current.current).toBeNull())
    expect(video.play).not.toHaveBeenCalled()
  })

  it('freezes the remaining duration safety budget during a manual pause', async () => {
    vi.useFakeTimers()
    const video = playableVideo()
    const { result } = renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(result.current.state).toBe('playing')
    act(() => {
      vi.advanceTimersByTime(4_000)
      result.current.pauseCommentary()
      vi.advanceTimersByTime(2_000)
    })
    await act(async () => result.current.resumeCommentary())
    expect(result.current.state).toBe('playing')
    act(() => vi.advanceTimersByTime(999))
    expect(result.current.current?.id).toBe('1')
    act(() => vi.advanceTimersByTime(2))
    expect(result.current.current).toBeNull()
    expect(video.play).not.toHaveBeenCalled()
  })

  describe('resumeCommentary', () => {
    async function pausedNote() {
      const video = playableVideo()
      const hook = renderHook(() =>
        useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
      )
      tick(video)
      await waitFor(() => expect(hook.result.current.state).toBe('playing'))
      act(() => hook.result.current.pauseCommentary())
      expect(hook.result.current.state).toBe('paused')
      return { video, result: hook.result, audio: FakeAudio.instances[0] }
    }

    it('a rejected play() on resume fails the note and leaves the video paused', async () => {
      const { video, result, audio } = await pausedNote()
      audio.play.mockImplementationOnce(() => Promise.reject(new Error('blocked')))
      await act(async () => result.current.resumeCommentary())
      expect(result.current.current).toBeNull()
      expect(result.current.error).toContain('Could not play')
      expect(video.play).not.toHaveBeenCalled()
    })

    it('an audio error after resume fails the note and leaves the video paused', async () => {
      const { video, result, audio } = await pausedNote()
      await act(async () => result.current.resumeCommentary())
      expect(result.current.state).toBe('playing')
      act(() => audio.onerror?.())
      expect(result.current.current).toBeNull()
      expect(result.current.error).toContain('Could not play')
      expect(video.play).not.toHaveBeenCalled()
    })

    it('bounds a pending resume play() to fifteen seconds', async () => {
      vi.useFakeTimers()
      const video = playableVideo()
      const { result } = renderHook(() =>
        useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
      )
      tick(video)
      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(result.current.state).toBe('playing')
      act(() => result.current.pauseCommentary())
      FakeAudio.instances[0].play.mockImplementationOnce(() => new Promise<void>(() => {}))
      act(() => { void result.current.resumeCommentary() })
      expect(result.current.state).toBe('loading')
      act(() => vi.advanceTimersByTime(14_999))
      expect(result.current.state).toBe('loading')
      act(() => vi.advanceTimersByTime(1))
      expect(result.current.current).toBeNull()
      expect(result.current.error).toContain('Could not play')
      expect(video.play).not.toHaveBeenCalled()
    })

    it('Skip during a pending resume play(): the late resolve pauses that audio and stays idle', async () => {
      const { video, result, audio } = await pausedNote()
      const pending = deferred<void>()
      audio.play.mockImplementationOnce(() => pending.promise)
      act(() => { void result.current.resumeCommentary() })
      expect(result.current.state).toBe('loading')
      act(() => result.current.skip())
      expect(result.current.state).toBe('idle')
      const pausesAfterSkip = audio.pause.mock.calls.length
      await act(async () => pending.resolve())
      expect(audio.pause).toHaveBeenCalledTimes(pausesAfterSkip + 1)
      expect(result.current.state).toBe('idle')
      expect(result.current.current).toBeNull()
      expect(video.play).not.toHaveBeenCalled()
    })

    it('is a no-op unless the note is paused', async () => {
      const video = playableVideo()
      let renders = 0
      const { result } = renderHook(() => {
        renders++
        return useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 })
      })
      tick(video)
      await waitFor(() => expect(result.current.state).toBe('playing'))
      const audio = FakeAudio.instances[0]
      const before = renders
      await act(async () => result.current.resumeCommentary())
      expect(audio.play).toHaveBeenCalledOnce()
      expect(renders).toBe(before)
      expect(result.current.state).toBe('playing')
    })
  })

  it('a video play gesture during voice cancels the note and lets the video play on', async () => {
    const video = playableVideo()
    const { result } = renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(result.current.state).toBe('playing'))
    const audio = FakeAudio.instances[0]
    act(() => video.dispatchEvent(new Event('play')))
    expect(video.pause).toHaveBeenCalledOnce()
    expect(video.paused).toBe(false)
    expect(audio.pause).toHaveBeenCalled()
    expect(result.current).toMatchObject({ state: 'idle', current: null, source: null })
    // The cancelled recording's late events do nothing, and the engine never calls play itself.
    act(() => audio.onended?.())
    act(() => { video.currentTime = 1.25; video.dispatchEvent(new Event('timeupdate')) })
    await act(async () => {})
    expect(loadAudio).toHaveBeenCalledOnce()
    expect(video.play).not.toHaveBeenCalled()
  })

  it('does not retro-fire prior notes when play begins from a non-zero time', () => {
    const video = playableVideo()
    video.currentTime = 10
    renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 2)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 10.25
      video.dispatchEvent(new Event('timeupdate'))
    })
    expect(loadAudio).not.toHaveBeenCalled()
  })

  it('never hints, fetches, or plays voice audio when disabled', () => {
    const video = playableVideo()
    const { result } = renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: false, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 0.25
      video.dispatchEvent(new Event('timeupdate'))
    })
    expect(result.current.hint).toBeNull()
    expect(loadAudio).not.toHaveBeenCalled()
    expect(FakeAudio.instances).toHaveLength(0)
  })

  it('recovers from URL and audio element failures', async () => {
    const video = playableVideo()
    loadAudio.mockImplementationOnce(() => ({ unwrap: () => Promise.reject(new Error('url failed')) }))
    const first = renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(video.play).toHaveBeenCalledTimes(1))
    first.unmount()

    const video2 = playableVideo()
    renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video2, notes: [voice('2', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video2.dispatchEvent(new Event('play'))
      video2.currentTime = 1
      video2.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(FakeAudio.instances.length).toBeGreaterThan(0))
    act(() => FakeAudio.instances.at(-1)?.onerror?.())
    await waitFor(() => expect(video2.play).toHaveBeenCalledTimes(1))
  })

  it('the duration plus three-second safety timer cannot strand the video', async () => {
    vi.useFakeTimers()
    const video = playableVideo()
    renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    act(() => vi.advanceTimersByTime(5001))
    expect(video.play).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('Escape skips the current interjection', async () => {
    const video = playableVideo()
    renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(FakeAudio.instances).toHaveLength(1))
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    expect(video.play).toHaveBeenCalledTimes(1)
  })

  it('a forward seek suppresses notes and a backward seek re-arms them', async () => {
    const video = playableVideo()
    renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 2)], audioEnabled: true, resetKey: 1 }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 5
      video.dispatchEvent(new Event('timeupdate'))
    })
    expect(loadAudio).not.toHaveBeenCalled()
    act(() => {
      video.currentTime = 1.8
      video.dispatchEvent(new Event('seeking'))
      video.dispatchEvent(new Event('seeked'))
      video.currentTime = 2.1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(loadAudio).toHaveBeenCalledTimes(1))
  })

  it('changing reviewer cancels audio without playing a detached context', async () => {
    const video = playableVideo()
    let resetKey = 1
    let audioEnabled = true
    const hook = renderHook(() =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled, resetKey }),
    )
    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1
      video.dispatchEvent(new Event('timeupdate'))
    })
    await waitFor(() => expect(hook.result.current.current).not.toBeNull())
    resetKey = 2
    hook.rerender()
    await waitFor(() => expect(hook.result.current.current).toBeNull())
    expect(video.play).not.toHaveBeenCalled()

    audioEnabled = false
    hook.rerender()
    expect(hook.result.current.current).toBeNull()
  })

  it('still fires a note when a re-render lands between two ticks', async () => {
    // Regression: the listener effect re-seeded prevTimeRef to the LIVE
    // currentTime on every run, and it runs on every render (its `notes`
    // dep is a fresh filter() array from useCommentaryTrack). That narrowed
    // the [prevTime, now] window crossedNotes inspects, so a note inside
    // the swallowed gap never played — permanently, since prevTime only
    // moves forward.
    const video = playableVideo()
    const hook = renderHook(() =>
      useVoiceInterjections({
        speechId: 1,
        videoEl: video,
        // Fresh array identity each render, exactly like the real caller.
        notes: [voice('1', 10.1)],
        audioEnabled: true,
        resetKey: 1,
      }),
    )

    act(() => {
      video.dispatchEvent(new Event('play'))
      video.currentTime = 10.0
      video.dispatchEvent(new Event('timeupdate'))
    })

    // A render between ticks — the poll/isFetching churn that happens for
    // reasons unrelated to the video clock.
    act(() => {
      video.currentTime = 10.2
      hook.rerender()
    })

    act(() => {
      video.currentTime = 10.25
      video.dispatchEvent(new Event('timeupdate'))
    })

    await waitFor(() => expect(FakeAudio.instances).toHaveLength(1))
  })

  it('preserves the same recording and manual pause when audio stays enabled across presentation changes', async () => {
    const video = playableVideo()
    const { result, rerender } = renderHook(({ presentation }) => {
      // Both Text + audio and Audio only project to the same capability.
      return useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: presentation !== 'off', resetKey: 1 })
    }, { initialProps: { presentation: 'all' } })
    tick(video)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    const audio = FakeAudio.instances[0]
    act(() => result.current.pauseCommentary())
    rerender({ presentation: 'voice' })
    expect(result.current.state).toBe('paused')
    expect(FakeAudio.instances).toHaveLength(1)
    expect(loadAudio).toHaveBeenCalledTimes(1)
    expect(audio.load).not.toHaveBeenCalled()
    await act(async () => result.current.resumeCommentary())
    rerender({ presentation: 'all' })
    expect(result.current.state).toBe('playing')
    expect(audio.play).toHaveBeenCalledTimes(2)
  })

  it('cancels disabled audio once and never starts video on a subsequent idle toggle', async () => {
    const video = playableVideo()
    const { result, rerender } = renderHook(({ audioEnabled }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled, resetKey: 1 }),
    { initialProps: { audioEnabled: true } })
    tick(video)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    rerender({ audioEnabled: false })
    expect(result.current.current).toBeNull()
    expect(video.play).toHaveBeenCalledOnce()
    rerender({ audioEnabled: true })
    rerender({ audioEnabled: false })
    expect(video.play).toHaveBeenCalledOnce()
  })

  it.each(['resolve', 'reject'] as const)('ignores late signed-URL %s after cancellation', async (outcome) => {
    const pending = deferred<{ audio: { url: string; expires_at: string } }>()
    loadAudio.mockImplementationOnce(() => ({ unwrap: () => pending.promise }))
    const video = playableVideo()
    const { result, rerender } = renderHook(({ audioEnabled }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled, resetKey: 1 }),
    { initialProps: { audioEnabled: true } })
    tick(video)
    expect(result.current.state).toBe('loading')
    rerender({ audioEnabled: false })
    await act(async () => {
      if (outcome === 'resolve') pending.resolve({ audio: { url: 'https://media/old', expires_at: '' } })
      else pending.reject(new Error('late failure'))
    })
    expect(FakeAudio.instances).toHaveLength(0)
    expect(video.play).toHaveBeenCalledOnce()
    expect(result.current.error).toBeNull()
  })

  it('a late old URL failure cannot cancel a new reviewer recording', async () => {
    const pending = deferred<{ audio: { url: string; expires_at: string } }>()
    loadAudio.mockImplementationOnce(() => ({ unwrap: () => pending.promise }))
    const video = playableVideo()
    const { result, rerender } = renderHook(({ reviewer }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice(String(reviewer), reviewer)], audioEnabled: true, resetKey: reviewer }),
    { initialProps: { reviewer: 1 } })
    tick(video)
    rerender({ reviewer: 2 })
    act(() => {
      video.currentTime = 1.5
      video.dispatchEvent(new Event('seeking'))
      video.dispatchEvent(new Event('seeked'))
    })
    tick(video, 2)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    await act(async () => pending.reject(new Error('old reviewer failure')))
    expect(result.current.current?.id).toBe('2')
    expect(result.current.state).toBe('playing')
    expect(video.play).not.toHaveBeenCalled()
  })

  it('shows canonical transcript updates without restarting audio and cancels a replaced asset', async () => {
    const video = playableVideo()
    const initial = voice('1', 1)
    const { result, rerender } = renderHook(({ notes }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes, audioEnabled: true, resetKey: 1 }),
    { initialProps: { notes: [initial] } })
    tick(video)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    const edited = { ...initial, body: 'Corrected transcript' }
    rerender({ notes: [edited] })
    expect(result.current.current?.body).toBe('Corrected transcript')
    expect(loadAudio).toHaveBeenCalledOnce()
    rerender({ notes: [{ ...edited, voice: { ...edited.voice!, asset_id: 99 } }] })
    expect(result.current.current).toBeNull()
    expect(video.play).toHaveBeenCalledOnce()
  })

  it('drops unpublished queued notes before they request audio', async () => {
    const video = playableVideo()
    const initial = [voice('1', 0.1), voice('2', 0.2)]
    const { result, rerender } = renderHook(({ notes }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes, audioEnabled: true, resetKey: 1 }),
    { initialProps: { notes: initial } })
    tick(video, 0.25)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    rerender({ notes: [initial[0]] })
    act(() => FakeAudio.instances[0].onended?.())
    expect(loadAudio).toHaveBeenCalledOnce()
    expect(video.play).toHaveBeenCalledOnce()
  })

  it('bounds URL loading and audio start together to fifteen seconds', async () => {
    vi.useFakeTimers()
    const pending = deferred<{ audio: { url: string; expires_at: string } }>()
    loadAudio.mockImplementationOnce(() => ({ unwrap: () => pending.promise }))
    class HangingAudio extends FakeAudio { override play = vi.fn(() => new Promise<void>(() => {})) }
    vi.stubGlobal('Audio', HangingAudio)
    const video = playableVideo()
    const { result } = renderHook(() => useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }))
    tick(video)
    act(() => vi.advanceTimersByTime(14_000))
    await act(async () => pending.resolve({ audio: { url: 'https://media/slow', expires_at: '' } }))
    expect(result.current.state).toBe('loading')
    act(() => vi.advanceTimersByTime(1001))
    expect(result.current.current).toBeNull()
    expect(result.current.error).toContain('Could not play')
    expect(video.play).toHaveBeenCalledOnce()
  })

  it('seeking cancels a paused interruption without playing either media element', async () => {
    const video = playableVideo()
    const { result } = renderHook(() => useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }))
    tick(video)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    act(() => result.current.pauseCommentary())
    const audio = FakeAudio.instances[0]
    act(() => {
      video.currentTime = 10
      video.dispatchEvent(new Event('seeking'))
      video.dispatchEvent(new Event('seeked'))
    })
    expect(result.current.current).toBeNull()
    expect(video.play).not.toHaveBeenCalled()
    expect(audio.play).toHaveBeenCalledOnce()
  })

  it.each(['resolve', 'reject'] as const)('ignores stale audio.play %s and old media events after a reviewer change', async (outcome) => {
    const pending = deferred<void>()
    class DelayedAudio extends FakeAudio { override play = vi.fn(() => pending.promise) }
    vi.stubGlobal('Audio', DelayedAudio)
    const video = playableVideo()
    const { result, rerender } = renderHook(({ reviewer }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice(String(reviewer), reviewer)], audioEnabled: true, resetKey: reviewer }),
    { initialProps: { reviewer: 1 } })
    tick(video)
    await waitFor(() => expect(FakeAudio.instances).toHaveLength(1))
    const staleEnd = FakeAudio.instances[0].onended
    const staleError = FakeAudio.instances[0].onerror
    vi.stubGlobal('Audio', FakeAudio)
    rerender({ reviewer: 2 })
    tick(video, 2)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    await act(async () => {
      if (outcome === 'resolve') pending.resolve()
      else pending.reject(new Error('old play failure'))
      staleEnd?.(); staleError?.()
    })
    expect(result.current.current?.id).toBe('2')
    expect(result.current.state).toBe('playing')
    expect(result.current.error).toBeNull()
    expect(video.play).not.toHaveBeenCalled()
    expect(loadAudio).toHaveBeenCalledTimes(2)
  })

  it('hides a playback error once audio is turned off', async () => {
    const video = playableVideo()
    const { result, rerender } = renderHook(({ audioEnabled }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled, resetKey: 1 }),
    { initialProps: { audioEnabled: true } })
    tick(video)
    await waitFor(() => expect(FakeAudio.instances.length).toBeGreaterThan(0))
    act(() => FakeAudio.instances.at(-1)?.onerror?.())
    expect(result.current.error).toContain('Could not play')
    rerender({ audioEnabled: false })
    expect(result.current.error).toBeNull()
    rerender({ audioEnabled: true })
    expect(result.current.error).toBeNull()
  })

  it('re-enables audio at future crossings without replaying notes passed while disabled', async () => {
    const video = playableVideo()
    const { result, rerender } = renderHook(({ audioEnabled }) =>
      useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 0.5), voice('2', 1.5)], audioEnabled, resetKey: 1 }),
    { initialProps: { audioEnabled: false } })
    tick(video, 1)
    rerender({ audioEnabled: true })
    act(() => { video.currentTime = 1.7; video.dispatchEvent(new Event('timeupdate')) })
    await waitFor(() => expect(result.current.current?.id).toBe('2'))
    expect(loadAudio).toHaveBeenCalledOnce()
    expect(loadAudio).toHaveBeenCalledWith({ speechId: 1, annotationId: '2' }, false)
  })

  it('is a plain scrub: does not fire at an exact scrubbed marker without an arm, but includes zero after reset and Play', async () => {
    const video = playableVideo()
    renderHook(() => useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1), voice('2', 0)], audioEnabled: true, resetKey: 1 }))
    act(() => {
      video.currentTime = 1
      video.dispatchEvent(new Event('seeking'))
      video.dispatchEvent(new Event('seeked'))
      video.dispatchEvent(new Event('play'))
      video.currentTime = 1.2
      video.dispatchEvent(new Event('timeupdate'))
    })
    expect(loadAudio).not.toHaveBeenCalled()
    act(() => {
      video.currentTime = 0
      video.dispatchEvent(new Event('seeking'))
      video.dispatchEvent(new Event('seeked'))
    })
    tick(video, 0.1)
    await waitFor(() => expect(loadAudio).toHaveBeenCalledWith({ speechId: 1, annotationId: '2' }, false))
  })

  describe('playhead tolerance on play', () => {
    function renderAt(start: number, playhead: number) {
      const video = playableVideo()
      video.currentTime = playhead
      renderHook(() => useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', start)], audioEnabled: true, resetKey: 1 }))
      return video
    }

    it('does not replay a just-saved note stamped 0.0004 s after the paused playhead', async () => {
      const video = renderAt(5.0004, 5)
      tick(video, 5.1)
      await act(async () => {})
      expect(loadAudio).not.toHaveBeenCalled()
      expect(video.pause).not.toHaveBeenCalled()
    })

    it('keeps the tolerance when the first tick after play reports the unchanged playhead', async () => {
      const video = renderAt(5.0004, 5)
      act(() => {
        video.dispatchEvent(new Event('play'))
        video.dispatchEvent(new Event('timeupdate'))
        video.currentTime = 5.1
        video.dispatchEvent(new Event('timeupdate'))
      })
      await act(async () => {})
      expect(loadAudio).not.toHaveBeenCalled()
    })

    it('keeps the tolerance when the first tick after play reports a playhead slightly behind it', async () => {
      const video = renderAt(5.0004, 5)
      act(() => {
        video.dispatchEvent(new Event('play'))
        video.currentTime = 4.9985
        video.dispatchEvent(new Event('timeupdate'))
        video.currentTime = 5.1
        video.dispatchEvent(new Event('timeupdate'))
      })
      await act(async () => {})
      expect(loadAudio).not.toHaveBeenCalled()
    })

    it('does not announce "commentary ahead" for a note inside the play tolerance', () => {
      const video = playableVideo()
      video.currentTime = 5
      const { result } = renderHook(() => useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 5.0004)], audioEnabled: true, resetKey: 1 }))
      act(() => {
        video.dispatchEvent(new Event('play'))
        video.dispatchEvent(new Event('timeupdate'))
      })
      expect(result.current.hint).toBeNull()
    })

    it('still fires a note 0.002 s ahead of the paused playhead', async () => {
      const video = renderAt(5.002, 5)
      tick(video, 5.1)
      await waitFor(() => expect(loadAudio).toHaveBeenCalledOnce())
    })

    it('keeps a 0.000 note firing on the first tick after play from zero', async () => {
      const video = renderAt(0, 0)
      tick(video, 0.0005)
      await waitFor(() => expect(loadAudio).toHaveBeenCalledOnce())
    })
  })

  describe('suppressResume', () => {
    it('ends a playing note without resuming the video', async () => {
      const video = playableVideo()
      const { result } = renderHook(() =>
        useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }))
      tick(video)
      await waitFor(() => expect(result.current.state).toBe('playing'))
      act(() => result.current.suppressResume())
      act(() => FakeAudio.instances[0].onended?.())
      await waitFor(() => expect(result.current.current).toBeNull())
      expect(video.play).not.toHaveBeenCalled()
    })

    it('holds for a note that is still loading, including Skip', async () => {
      const pending = deferred<{ audio: { url: string; expires_at: string } }>()
      loadAudio.mockImplementationOnce(() => ({ unwrap: () => pending.promise }))
      const video = playableVideo()
      const { result } = renderHook(() =>
        useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }))
      tick(video)
      expect(result.current.state).toBe('loading')
      act(() => result.current.suppressResume())
      act(() => result.current.skip())
      expect(result.current.current).toBeNull()
      expect(video.play).not.toHaveBeenCalled()
    })

    it('lets notes queued from the same crossing play, then leaves the video paused', async () => {
      const video = playableVideo()
      const { result } = renderHook(() =>
        useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 0.1), voice('2', 0.2)], audioEnabled: true, resetKey: 1 }))
      act(() => {
        video.dispatchEvent(new Event('play'))
        video.currentTime = 0.25
        video.dispatchEvent(new Event('timeupdate'))
      })
      await waitFor(() => expect(FakeAudio.instances).toHaveLength(1))
      act(() => result.current.suppressResume())
      act(() => FakeAudio.instances[0].onended?.())
      await waitFor(() => expect(FakeAudio.instances).toHaveLength(2))
      act(() => FakeAudio.instances[1].onended?.())
      await waitFor(() => expect(result.current.current).toBeNull())
      expect(video.play).not.toHaveBeenCalled()
    })

    it('does nothing with no active note, so the next interjection still resumes', async () => {
      const video = playableVideo()
      const { result } = renderHook(() =>
        useVoiceInterjections({ speechId: 1, videoEl: video, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }))
      act(() => result.current.suppressResume())
      tick(video)
      await waitFor(() => expect(result.current.state).toBe('playing'))
      act(() => FakeAudio.instances[0].onended?.())
      await waitFor(() => expect(video.play).toHaveBeenCalledOnce())
    })

    it('is a callable no-op when there is no video', () => {
      const { result } = renderHook(() =>
        useVoiceInterjections({ speechId: 1, videoEl: null, notes: [], audioEnabled: true, resetKey: 1 }))
      expect(() => result.current.suppressResume()).not.toThrow()
    })
  })

  it('videoEl going null stops the note without resuming; a returning video gets a fresh controller with no replay', async () => {
    const video = playableVideo()
    const { result, rerender } = renderHook(({ el }: { el: HTMLVideoElement | null }) =>
      useVoiceInterjections({ speechId: 1, videoEl: el, notes: [voice('1', 1)], audioEnabled: true, resetKey: 1 }),
    { initialProps: { el: video as HTMLVideoElement | null } })
    tick(video)
    await waitFor(() => expect(result.current.state).toBe('playing'))
    const audio = FakeAudio.instances[0]
    rerender({ el: null })
    expect(result.current.current).toBeNull()
    expect(audio.pause).toHaveBeenCalled()
    expect(video.play).not.toHaveBeenCalled()
    // Video returns paused at 1.0 s (past the note): nothing replays on Play.
    video.currentTime = 1
    rerender({ el: video })
    loadAudio.mockClear()
    tick(video, 1.2)
    await act(async () => {})
    expect(loadAudio).not.toHaveBeenCalled()
    expect(result.current.current).toBeNull()
  })
})
