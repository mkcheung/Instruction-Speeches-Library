import { combineSlices, configureStore } from '@reduxjs/toolkit'
import { authApi } from '@/features/auth/authApi'
import { authSessionReducer, type AuthSessionState } from '@/features/auth/authSession'
import { createAuthSessionMiddleware } from '@/features/auth/authSessionMiddleware'
import { broadcastAuthChange } from '@/features/auth/authSessionBrowser'
import { profileApi } from '@/features/profile/profileApi'
import { speechApi } from '@/features/speech/speechApi'
import { reviewApi } from '@/features/review/reviewApi'
import { notificationApi } from '@/features/notification/notificationApi'
import { annotationApi } from '@/features/annotation/annotationApi'
import { essayApi } from '@/features/essay/essayApi'
import { captionApi } from '@/features/caption/captionApi'
import { transcriptApi } from '@/features/transcript/transcriptApi'
import { reportApi } from '@/features/report/reportApi'
import { privacyApi } from '@/features/privacy/privacyApi'
import { coachApplicationApi } from '@/features/coachApplication/coachApplicationApi'
import { connectionApi } from '@/features/connection/connectionApi'
import { connectionSessionMiddleware, connectionSessionReducer } from '@/features/connection/connectionSession'
import { commentaryPreferenceSession } from '@/features/annotation/commentaryPreferenceSession'

/** Every private cache. Auth is managed separately and is not in this tuple. */
export const privateApis = [
  profileApi, speechApi, reviewApi, notificationApi, annotationApi, essayApi,
  captionApi, transcriptApi, reportApi, privacyApi, coachApplicationApi, connectionApi,
] as const

/** State key order matches the former hand-written map: authSession, each API, connectionSession. */
const rootReducer = combineSlices(
  { authSession: authSessionReducer }, authApi, ...privateApis, { connectionSession: connectionSessionReducer },
)

interface CreateAppStoreOptions {
  /** Seed an accepted identity (test fixtures; see `acceptedAuthSessionState`). */
  authSession?: AuthSessionState
  /** Unit tests do not need frame-batched notifications (see renderWithProviders). */
  autoBatch?: boolean
  broadcast?: () => void
}

/**
 * The single composition of reducers and middleware. The identity middleware
 * is placed before every domain/API middleware so it observes (and fences)
 * each action first; the connection and commentary adapters derive from it.
 */
export function createAppStore({ authSession, autoBatch = true, broadcast = broadcastAuthChange }: CreateAppStoreOptions = {}) {
  return configureStore({
    reducer: rootReducer,
    preloadedState: authSession ? { authSession } : undefined,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(
        createAuthSessionMiddleware({ authApi, privateApis, broadcast }),
        connectionSessionMiddleware,
        commentaryPreferenceSession,
        ...[authApi, ...privateApis].map((api) => api.middleware),
      ),
    enhancers: (getDefaultEnhancers) => getDefaultEnhancers({ autoBatch }),
  })
}
