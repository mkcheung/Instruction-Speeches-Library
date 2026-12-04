import { createApi } from '@reduxjs/toolkit/query/react'
import { baseQueryWithCsrfRetry } from '@/lib/baseQuery'
import { CONNECTION_TAGS } from './tags'
import type {
  Connection,
  FriendsQueryArgs,
  FriendsResponse,
  FriendSampleArgs,
  FriendSampleResponse,
  FindFriendsQueryArgs,
  FindFriendsResponse,
  FriendRelationshipResponse,
  ProfileTimelineResponse,
  ProfileTimelineTab,
  SendConnectionRequestPayload,
} from '@/features/connection/types'

function unwrapConnection(response: { connection: Connection }): Connection {
  return response.connection
}

/** Keep the viewer cache partition while sharing normalization with the HTTP query. */
function normalizedFriendsArgs<T extends { search?: string; cursor?: string | null }>(args: T) {
  return { ...args, search: args.search?.trim() ?? '', cursor: args.cursor ?? null }
}

/**
 * STEP-13-social-layer.md, following `essayApi.ts`/`reviewApi.ts`'s
 * per-domain-slice convention exactly (own `tagTypes`, own
 * `baseQueryWithCsrfRetry` wiring, one slice per domain).
 *
 * Reconciled directly against the real backend
 * (`api/app/Http/Controllers/Api/ConnectionController.php`,
 * `ProfileTimelineController.php`, `routes/api.php`) once it landed —
 * every response either matches the wire shape 1:1 (list endpoints, same
 * convention `searchReviewers` in `reviewApi.ts` uses) or runs through an
 * explicit `transformResponse` (the singular `{connection: ...}`
 * mutation envelope) — the STEP-08 failure mode (mocked tests passing
 * despite a real envelope mismatch) this convention exists to prevent.
 *
 * Routes:
 *   POST /api/connections                          — request (also
 *                                                      re-request after
 *                                                      `declined`)
 *   POST /api/connections/{id}/accept
 *   POST /api/connections/{id}/decline
 *   POST /api/connections/{id}/block
 *   GET  /api/u/{username}/timeline?tab=left|received&cursor=...
 */
export const connectionApi = createApi({
  reducerPath: 'connectionApi',
  baseQuery: baseQueryWithCsrfRetry,
  tagTypes: CONNECTION_TAGS,
  endpoints: (builder) => ({
    getFriends: builder.query<FriendsResponse, FriendsQueryArgs>({
      query: (args) => {
        const { view, search, cursor } = normalizedFriendsArgs(args)
        const params = new URLSearchParams({ view })
        if (search) params.set('search', search)
        if (cursor) params.set('cursor', cursor)
        return `/api/friends?${params}`
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => ({
        endpointName, ...normalizedFriendsArgs(queryArgs),
      }),
      providesTags: ['Friends'],
    }),
    /** The profile page's friends card. Every response is a new random
     * set, so callers refetch on mount instead of reusing a cached order. */
    getFriendSample: builder.query<FriendSampleResponse, FriendSampleArgs>({
      query: ({ limit = 9 }) => `/api/friends/sample?limit=${limit}`,
      providesTags: ['FriendSample'],
    }),
    findFriends: builder.query<FindFriendsResponse, FindFriendsQueryArgs>({
      query: (args) => {
        const { search, cursor } = normalizedFriendsArgs(args)
        const params = new URLSearchParams({ search })
        if (cursor) params.set('cursor', cursor)
        return `/api/friends/find?${params}`
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => ({
        endpointName, ...normalizedFriendsArgs(queryArgs),
      }),
      providesTags: ['Friends'],
    }),
    getFriendRelationship: builder.query<FriendRelationshipResponse, { viewerId: string; targetId: string | number }>({
      query: ({ targetId }) => `/api/friends/relationship/${encodeURIComponent(targetId)}`,
      providesTags: ['FriendRelationship'],
    }),
    getProfileTimeline: builder.query<
      ProfileTimelineResponse,
      { username: string; tab: ProfileTimelineTab; cursor?: string | null }
    >({
      query: ({ username, tab, cursor }) => {
        const params = new URLSearchParams({ tab })
        if (cursor) params.set('cursor', cursor)
        return `/api/u/${encodeURIComponent(username)}/timeline?${params.toString()}`
      },
      providesTags: (_result, _error, { username, tab }) => [
        { type: 'ProfileTimeline' as const, id: `${username}:${tab}` },
      ],
    }),

    sendConnectionRequest: builder.mutation<Connection, SendConnectionRequestPayload>({
      query: (body) => ({ url: '/api/connections', method: 'POST', body }),
      transformResponse: unwrapConnection,
      invalidatesTags: CONNECTION_TAGS,
    }),

    acceptConnection: builder.mutation<Connection, number>({
      query: (id) => ({ url: `/api/connections/${id}/accept`, method: 'POST' }),
      transformResponse: unwrapConnection,
      invalidatesTags: CONNECTION_TAGS,
    }),

    declineConnection: builder.mutation<Connection, number>({
      query: (id) => ({ url: `/api/connections/${id}/decline`, method: 'POST' }),
      transformResponse: unwrapConnection,
      invalidatesTags: CONNECTION_TAGS,
    }),

    blockConnection: builder.mutation<Connection, number>({
      query: (id) => ({ url: `/api/connections/${id}/block`, method: 'POST' }),
      transformResponse: unwrapConnection,
      invalidatesTags: CONNECTION_TAGS,
    }),
  }),
})

export const {
  useGetFriendsQuery,
  useGetFriendSampleQuery,
  useFindFriendsQuery,
  useGetFriendRelationshipQuery,
  useGetProfileTimelineQuery,
  useSendConnectionRequestMutation,
  useAcceptConnectionMutation,
  useDeclineConnectionMutation,
  useBlockConnectionMutation,
} = connectionApi
