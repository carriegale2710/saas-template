'use client'

import { PostHogProvider as PHProvider } from 'posthog-js/react'
import { useMemo, useSyncExternalStore } from 'react'
import PostHogPageView from '@/components/PostHogPageView'
import { initPostHog } from '@/utils/posthog'

const subscribeToNothing = () => () => {}

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  // false on the server and during hydration, true once mounted in the browser
  const isClient = useSyncExternalStore(subscribeToNothing, () => true, () => false)

  const client = useMemo(() => (isClient ? initPostHog() : null), [isClient])

  if (!client) return null

  return (
    <PHProvider client={client}>
      <PostHogPageView />
      {children}
    </PHProvider>
  )
}