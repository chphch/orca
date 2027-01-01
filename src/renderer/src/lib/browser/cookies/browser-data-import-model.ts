import { isFirefoxCustomProfileId } from '#shared/browser/import/firefox-profile-labels'
import type {
  BrowserImportFile,
  BrowserImportFileKind,
  BrowserDataImportSelection,
  BrowserImportCategory,
  BrowserImportProfile
} from '#shared/browser/import/browser-data-import-types'

export type BrowserImportDestinationRoute =
  | { kind: 'local' }
  | { kind: 'ssh'; sshTargetId: string; hostLabel: string }
  | { kind: 'remote-runtime'; hostLabel: string; environmentId: string }

export type DetectedImportBrowser = {
  family: string
  label: string
  profiles: BrowserImportProfile[]
  selectedProfile: string
}

export type BrowserImportSourceOption = {
  key: string
  browserFamily: string
  browserLabel: string
  profileDirectory: string
  directoryLabel?: string
  profileName: string
  available: BrowserDataImportSelection
  duplicateName?: boolean
  /** The computer it was listed on, for a paired server's import; a page leaves this desktop's unset. */
  machine?: 'client' | 'remote'
}

/** A started import: the source and sites a Retry repeats. */
export type BrowserImportRun = {
  categories: BrowserDataImportSelection
  source: BrowserImportSourceOption
  sites: string[] | undefined
  extensionIds: string[]
  files: Partial<Record<BrowserImportFileKind, BrowserImportFile>>
}

export type BrowserImportGroup = {
  /** Two computers can list the same browser, so the family alone doesn't name a row. */
  key: string
  family: string
  label: string
  profiles: BrowserImportSourceOption[]
}

export const NO_CATEGORIES: BrowserDataImportSelection = {
  passwords: false,
  cookies: false,
  history: false,
  extensions: false
}

export const BROWSER_IMPORT_CATEGORY_ORDER: readonly BrowserImportCategory[] = [
  'passwords',
  'cookies',
  'history',
  'extensions'
]

export const DEFAULT_BROWSER_IMPORT_SELECTION: BrowserDataImportSelection = {
  passwords: true,
  cookies: true,
  history: true,
  extensions: false
}

export const COOKIES_ONLY: BrowserDataImportSelection = { ...NO_CATEGORIES, cookies: true }
export const SIGN_INS_ONLY: BrowserDataImportSelection = { ...COOKIES_ONLY, passwords: true }

/** `carried` limits an import for a paired server's tabs; a profile with none of it is left out. */
export function buildBrowserImportGroups(
  browsers: readonly DetectedImportBrowser[],
  machine?: BrowserImportSourceOption['machine'],
  carried?: BrowserDataImportSelection
): BrowserImportGroup[] {
  const groups: BrowserImportGroup[] = []
  for (const browser of browsers) {
    const profiles =
      browser.profiles.length > 0
        ? browser.profiles
        : [{ name: browser.selectedProfile, directory: browser.selectedProfile }]
    const options: BrowserImportSourceOption[] = []
    const seen = new Map<string, BrowserImportSourceOption>()
    for (const profile of profiles) {
      const listed = profile.available ?? COOKIES_ONLY
      const available = carried ? effectiveImportCategories(carried, listed) : listed
      if (carried && !hasAnyCategorySelected(available)) {
        continue
      }
      // Firefox's picker labels already include the folder. Here it has its own column.
      const suffix = ` · ${profile.directory}`
      const label =
        browser.family === 'firefox' && profiles.length > 1 && profile.name.endsWith(suffix)
          ? profile.name.slice(0, -suffix.length)
          : profile.name || profile.directory
      const opaque = browser.family === 'firefox' && isFirefoxCustomProfileId(profile.directory)
      const directoryLabel = opaque ? profile.directoryLabel : profile.directory
      const name =
        directoryLabel || profiles.length === 1 ? label : `${options.length + 1}. ${label}`
      const duplicate = seen.get(name)
      if (duplicate) {
        duplicate.duplicateName = true
      }
      const option: BrowserImportSourceOption = {
        available,
        key: `${machine ?? ''}\0${browser.family}\0${profile.directory}`,
        browserFamily: browser.family,
        browserLabel: browser.label,
        profileDirectory: profile.directory,
        directoryLabel,
        profileName: name,
        duplicateName: Boolean(duplicate),
        ...(machine ? { machine } : {})
      }
      seen.set(name, option)
      options.push(option)
    }
    if (options.length) {
      groups.push({
        key: `${machine ?? ''}\0${browser.family}`,
        family: browser.family,
        label: browser.label,
        profiles: options
      })
    }
  }
  return groups
}

export function effectiveImportCategories(
  selection: BrowserDataImportSelection,
  available: BrowserDataImportSelection | undefined
): BrowserDataImportSelection {
  return {
    passwords: Boolean(available?.passwords && selection.passwords),
    cookies: Boolean(available?.cookies && selection.cookies),
    history: Boolean(available?.history && selection.history),
    extensions: Boolean(available?.extensions && selection.extensions)
  }
}

export function hasAnyCategorySelected(selection: BrowserDataImportSelection): boolean {
  return selection.passwords || selection.cookies || selection.history || selection.extensions
}
