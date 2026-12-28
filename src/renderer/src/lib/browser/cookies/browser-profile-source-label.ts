import { translate } from '@/i18n/i18n'
import { BROWSER_FAMILY_LABELS } from '#shared/browser/browser-family-labels'
import type { BrowserSessionProfileSource } from '#shared/browser/workspaces/browser-workspace-types'

/** What a profile's cookies were imported from, naming the server when its own browser was read. */
export function browserProfileSourceLabel(
  { browserFamily, profileName, fromServer }: BrowserSessionProfileSource,
  hostLabel: string | null,
  t = translate
): string {
  const browser = BROWSER_FAMILY_LABELS[browserFamily] ?? browserFamily
  const source = profileName ? `${browser} (${profileName})` : browser
  return browserSourceOnHost(source, fromServer, hostLabel, t)
}

export function browserSourceOnHost(
  source: string,
  fromServer: boolean | undefined,
  hostLabel: string | null,
  t = translate
): string {
  return fromServer && hostLabel
    ? t('browser.import.sourceOnHost', '{{source}} on {{host}}', { source, host: hostLabel })
    : source
}
