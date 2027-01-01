import { z } from 'zod'
import { BROWSER_FAMILY_LABELS } from '#shared/browser/browser-family-labels'
import type {
  BrowserDataImportRequest,
  BrowserDataImportResult
} from '#shared/browser/import/browser-data-import-types'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import type { RuntimeRpcResponse } from '#shared/remote-runtime/rpc/runtime-rpc-envelope'
import { translateMain } from '../../i18n/main-i18n'
import { getRuntimeEnvironmentRegistryRoot } from '../../runtime/environments/catalog/runtime-environment-registry-root'
import { callRuntimeEnvironment } from '../../runtime/environments/requests/runtime-environment-transport-routing'
import {
  getPairedRuntimeBrowserClientRouteIdentity,
  nextTabClientRouteIdentity
} from '../client-hosts/lifecycle/paired-runtime-browser-client-host-state'
import { localBrowserProfileIdForServerProfile } from '../sessions/profiles/browser-session-local-profile'
import { importPasswordsCategory, type PasswordsRead } from './browser-data-import-categories'

// The server may be waiting on a keychain prompt.
const READ_TIMEOUT_MS = 60_000

const SourcePasswordsReply = lazyZodSchema(() =>
  z.discriminatedUnion('ok', [
    z.object({
      ok: z.literal(true),
      rows: z.array(
        z.object({
          origin: z.string(),
          username: z.string(),
          password: z.string(),
          createdAt: z.number().optional()
        })
      ),
      undecryptable: z.number().int().nonnegative()
    }),
    z.object({ ok: z.literal(false), message: z.string() })
  ])
)

const connectionEnded = (): PasswordsRead => ({
  ok: false,
  message: translateMain(
    'browser.cookieImport.errors.connectionEnded',
    'The connection to this server ended during the import. Reconnect and try again.'
  )
})

/**
 * Copies the passwords a paired server's own browser saved into the vault this desktop fills that
 * server's tabs from. They stay in main: the window gets counts.
 */
export async function importPairedServerPasswords(
  request: Pick<BrowserDataImportRequest, 'profileId' | 'browserFamily' | 'browserProfile'> & {
    environmentId: string
  },
  signal?: AbortSignal
): Promise<BrowserDataImportResult> {
  const { environmentId, browserFamily, browserProfile } = request
  const profileId = localBrowserProfileIdForServerProfile(request.profileId)
  if (!profileId) {
    return { ok: false, reason: 'Session profile not found.' }
  }
  if (!browserProfile) {
    return { ok: false, reason: 'Invalid browser profile name.' }
  }
  const browserLabel = BROWSER_FAMILY_LABELS[browserFamily] ?? browserFamily
  const passwords = await importPasswordsCategory(
    { family: browserFamily, label: browserLabel, selectedProfile: browserProfile },
    profileId,
    undefined,
    signal,
    () => readServerPasswords(environmentId, { browserFamily, browserProfile })
  )
  return { ok: true, browserFamily, browserLabel, categories: { passwords } }
}

async function readServerPasswords(
  environmentId: string,
  params: { browserFamily: string; browserProfile: string }
): Promise<PasswordsRead> {
  // A tab moved here has a route even where the server draws the next one.
  const route =
    getPairedRuntimeBrowserClientRouteIdentity(environmentId) ??
    (await nextTabClientRouteIdentity(environmentId))
  if (!route) {
    return connectionEnded()
  }
  let response: RuntimeRpcResponse<unknown>
  try {
    response = await callRuntimeEnvironment(
      getRuntimeEnvironmentRegistryRoot(),
      environmentId,
      'browser.profileReadSourcePasswords',
      params,
      READ_TIMEOUT_MS,
      route.pairingRevision
    )
  } catch {
    // The error is not logged: one about the reply's text could quote a password.
    console.warn("[browser] could not read the server's saved passwords")
    return connectionEnded()
  }
  if (!response.ok) {
    return response.error.code === 'runtime_environment_changed'
      ? {
          ok: false,
          message: translateMain(
            'browser.cookieImport.errors.serverRepaired',
            'This server was re-paired during the import. Try again.'
          )
        }
      : { ok: false, message: response.error.message, onServer: true }
  }
  const reply = SourcePasswordsReply.safeParse(response.result)
  if (!reply.success) {
    return { ok: false, message: 'The server sent an unreadable list of passwords.' }
  }
  return reply.data.ok ? reply.data : { ...reply.data, onServer: true }
}
