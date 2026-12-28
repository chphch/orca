import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useOrcaTeamFeatureBlocked } from '@/lib/orca-team-policy'
import {
  buildBrowserImportGroups,
  type DetectedImportBrowser
} from '@/lib/browser/cookies/browser-data-import-model'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import { appStoreActions } from '@/store/actions'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { browserPickerSources } from '#shared/browser/import/firefox-profile-labels'
import { BROWSER_SOURCE_COOKIE_READ_RUNTIME_CAPABILITY } from '#shared/browser/runtime/browser-runtime-capabilities'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '#shared/orca-profiles/orca-cloud-team-policy'
import type { BrowserDataImportDialogProps } from './BrowserDataImportDialog'

const EMPTY_BROWSERS: readonly DetectedImportBrowser[] = []

function useImportPolicy() {
  const passwordsBlocked = useOrcaTeamFeatureBlocked(
    ORCA_CLOUD_TEAM_POLICY_FLAGS.browserPasswordImport
  )
  const cookiesBlocked = useOrcaTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.browserCookieImport)
  const extensionsBlocked = useOrcaTeamFeatureBlocked(
    ORCA_CLOUD_TEAM_POLICY_FLAGS.browserExtensions
  )
  const extensionsEnabled = useAppStoreKey(
    'settings',
    (settings) => settings?.browserExtensionsEnabled !== false
  )

  return {
    passwords: !passwordsBlocked,
    cookies: !cookiesBlocked,
    extensions: !extensionsBlocked && extensionsEnabled
  }
}

function useInstalledSources(
  {
    detectedBrowsers: propBrowsers,
    detectedBrowsersLoaded: propLoaded,
    onFetchDetectedBrowsers
  }: BrowserDataImportDialogProps,
  cookiesOnlyRemote: boolean
) {
  const mountedRef = useMountedRef()
  const storeBrowsers = useAppStoreKey('detectedBrowsers', (detectedBrowsers) =>
    propBrowsers ? null : detectedBrowsers
  )
  const storeLoaded = useAppStoreKey('detectedBrowsersLoaded', (detectedBrowsersLoaded) =>
    propBrowsers ? true : detectedBrowsersLoaded
  )
  const sourceMachine = useAppStoreKey('detectedBrowsersHost', (host) =>
    propBrowsers ? undefined : host?.machine
  )
  const detectedBrowsers = propBrowsers ?? storeBrowsers ?? EMPTY_BROWSERS
  const detectedBrowsersLoaded = propLoaded ?? storeLoaded

  const groups = useMemo(
    () => buildBrowserImportGroups(detectedBrowsers, sourceMachine, cookiesOnlyRemote),
    [detectedBrowsers, sourceMachine, cookiesOnlyRemote]
  )
  const fetchCallbackRef = useRef(onFetchDetectedBrowsers)
  const [searchFailed, setSearchFailed] = useState(false)

  const searchForBrowsers = useCallback(async (): Promise<void> => {
    if (fetchCallbackRef.current) {
      fetchCallbackRef.current()
      return
    }
    setSearchFailed(false)
    await appStoreActions.fetchDetectedBrowsers()
    // Settling without a result means the search itself never ran.
    if (mountedRef.current && !useAppStore.getState().detectedBrowsersLoaded) {
      setSearchFailed(true)
    }
  }, [mountedRef])

  useEffect(() => {
    void searchForBrowsers()
  }, [searchForBrowsers])

  return {
    groups,
    detectedBrowsers,
    sourceMachine,
    detectedBrowsersLoaded,
    searchFailed,
    searchForBrowsers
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
              : { environmentId: target, browsers: browsers ?? EMPTY_BROWSERS }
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
    browsers: settled ? found.browsers : EMPTY_BROWSERS,
    searching: target !== null && !settled
  }
}

function importRoute({ pageRoute, destinationRoute }: BrowserDataImportDialogProps) {
  return pageRoute && pageRoute.kind !== 'local' ? pageRoute : destinationRoute
}

// Different hosts commonly share the same profile id. Changing a display label is harmless.
export function browserImportTargetKey(props: BrowserDataImportDialogProps): string {
  const route = importRoute(props)
  if (!route || route.kind === 'local') {
    return JSON.stringify([props.profileId, 'local'])
  }
  const host = route.kind === 'ssh' ? route.sshTargetId : route.environmentId
  const page = route.kind === 'client-host' ? route.browserPageId : null
  return JSON.stringify([props.profileId, route.kind, host, page])
}

export function useBrowserImportSources(props: BrowserDataImportDialogProps) {
  const route = importRoute(props)
  const cookiesOnlyRemote = route?.kind === 'client-host' || route?.kind === 'remote-runtime'
  const sshTargetId = route?.kind === 'ssh' ? route.sshTargetId : undefined
  const remoteHostLabel = route && route.kind !== 'local' ? route.hostLabel : null

  const installed = useInstalledSources(props, cookiesOnlyRemote)
  // Settings already lists the server's own browsers unless this desktop hosts its pages.
  const server = useServerBrowsers(
    route?.kind === 'client-host' ||
      (route?.kind === 'remote-runtime' && installed.sourceMachine === 'client')
      ? route.environmentId
      : null
  )
  const serverGroups = useMemo(
    () => buildBrowserImportGroups(server.browsers, 'remote', true),
    [server.browsers]
  )
  const policy = useImportPolicy()
  const [localApi] = useState(() => window.api.browser.sessionImportSources)
  const previewApi = !installed.sourceMachine && !cookiesOnlyRemote ? localApi : undefined
  const api = !route || route.kind === 'local' ? previewApi : undefined
  return {
    ...installed,
    detectedBrowsersLoaded: installed.detectedBrowsersLoaded && !server.searching,
    /** The paired server's own browsers, when `groups` holds this desktop's. */
    serverGroups,
    serverBrowsers: server.browsers,
    api,
    previewApi,
    policy: { ...policy, history: true },
    route,
    cookiesOnlyRemote,
    blockedByPolicy: cookiesOnlyRemote && !policy.cookies,
    sshTargetId,
    remoteHostLabel
  }
}

export type BrowserImportSources = ReturnType<typeof useBrowserImportSources>
