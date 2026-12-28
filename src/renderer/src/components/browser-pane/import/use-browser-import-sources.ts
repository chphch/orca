import { useEffect, useMemo, useState } from 'react'
import {
  buildBrowserImportSourceOptions,
  defaultBrowserImportSourceOption,
  type BrowserImportDestinationRoute,
  type BrowserImportSourceOption,
  type DetectedImportBrowser
} from '@/lib/browser/cookies/browser-data-import-model'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { BrowserPageCookieImportRoute } from '@/store/slices/browser/browser-slice-contract'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { browserPickerSources } from '#shared/browser/import/firefox-profile-labels'
import { BROWSER_SOURCE_COOKIE_READ_RUNTIME_CAPABILITY } from '#shared/browser/runtime/browser-runtime-capabilities'

const NO_BROWSERS: readonly DetectedImportBrowser[] = []

/** The browsers an import can read: this desktop's, then the paired server's own. */
export function useBrowserImportSources({
  route,
  detectedBrowsers,
  detectedBrowsersLoaded,
  activeProfileAccount
}: {
  route: BrowserPageCookieImportRoute | BrowserImportDestinationRoute | undefined
  detectedBrowsers: readonly DetectedImportBrowser[]
  detectedBrowsersLoaded: boolean
  activeProfileAccount: string | null
}): {
  options: readonly BrowserImportSourceOption[]
  loaded: boolean
  selected: BrowserImportSourceOption | null
  select: (key: string) => void
  /** The paired server that lists a source's sites; null when this desktop does. */
  siteListEnvironmentId: (source: BrowserImportSourceOption) => string | null
} {
  const [selectedKey, select] = useState('')
  // Settings already lists the server's own browsers unless this desktop hosts its pages.
  const storeListsDesktop = useAppStoreKey(
    'detectedBrowsersHost',
    (listedHost) => listedHost?.machine === 'client'
  )
  const serverEnvironmentId =
    route?.kind === 'client-host' || (route?.kind === 'remote-runtime' && storeListsDesktop)
      ? route.environmentId
      : null
  const server = useServerBrowsers(serverEnvironmentId)

  const deviceOptions = useMemo(
    () => buildBrowserImportSourceOptions(detectedBrowsers),
    [detectedBrowsers]
  )
  const serverOptions = useMemo(
    () => buildBrowserImportSourceOptions(server.browsers, 'server'),
    [server.browsers]
  )
  const options = useMemo(
    () => [...deviceOptions, ...serverOptions],
    [deviceOptions, serverOptions]
  )

  return {
    options,
    loaded: detectedBrowsersLoaded && !server.searching,
    selected:
      options.find((option) => option.key === selectedKey) ??
      defaultBrowserImportSourceOption(detectedBrowsers, deviceOptions, activeProfileAccount) ??
      defaultBrowserImportSourceOption(server.browsers, serverOptions, activeProfileAccount),
    select,
    siteListEnvironmentId: (source) =>
      source.fromServer
        ? serverEnvironmentId
        : route?.kind === 'remote-runtime'
          ? route.environmentId
          : null
  }
}

/** The browsers installed on a paired server that can hand their cookies to this desktop. */
function useServerBrowsers(environmentId: string | null): {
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
      .then(({ browsers }) => browserPickerSources(browsers))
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
