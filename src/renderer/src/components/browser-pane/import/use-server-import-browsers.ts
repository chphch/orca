import { useEffect, useState } from 'react'
import type { DetectedImportBrowser } from '@/lib/browser/cookies/browser-data-import-model'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { BROWSER_SOURCE_COOKIE_READ_RUNTIME_CAPABILITY } from '#shared/browser/runtime/browser-runtime-capabilities'

const NO_BROWSERS: readonly DetectedImportBrowser[] = []

/** The browsers installed on a paired server that can hand their cookies to this desktop. */
export function useServerImportBrowsers(environmentId: string | null): {
  browsers: readonly DetectedImportBrowser[]
  searching: boolean
} {
  const canRead = useRuntimeHostStatusSelector(
    environmentId,
    (entry) =>
      entry?.status?.capabilities?.includes(BROWSER_SOURCE_COOKIE_READ_RUNTIME_CAPABILITY) === true
  )
  const target = canRead ? environmentId : null
  const [found, setFound] = useState<{
    environmentId: string
    browsers: readonly DetectedImportBrowser[]
  } | null>(null)

  useEffect(() => {
    if (!target) {
      return
    }
    let current = true
    void callRuntimeRpc(
      { kind: 'environment', environmentId: target },
      'browser.profileDetectBrowsers',
      undefined,
      { timeoutMs: 15_000 }
    )
      .then(({ browsers }) => browsers)
      .catch(() => null)
      .then((browsers) => {
        if (current) {
          setFound((earlier) =>
            browsers === null && earlier?.environmentId === target
              ? earlier
              : { environmentId: target, browsers: browsers ?? NO_BROWSERS }
          )
        }
      })
    return () => {
      current = false
    }
  }, [target])

  // Kept while the server is away: dropping a picked browser would import another one in its place.
  const settled = found !== null && found.environmentId === environmentId
  return {
    browsers: settled ? found.browsers : NO_BROWSERS,
    searching: target !== null && !settled
  }
}
