import { app } from 'electron'

// chphch/orca fork: our macOS build carries no Apple signature, so the login keychain treats
// every new build as a different app and asks again, which stalls a headless `orca serve`.
// Chromium's mock keychain keeps secrets out of the keychain, in files only this user can read.
export function enableMockKeychainForSelfBuiltMacApp(): void {
  if (process.platform === 'darwin' && !app.commandLine.hasSwitch('use-mock-keychain')) {
    app.commandLine.appendSwitch('use-mock-keychain')
  }
}
