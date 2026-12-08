// chphch/orca fork: our own pipeline builds and deploys this app, so it must never install
// upstream releases, whether a background check or a paired client or phone asks for one.
// Each updater entry point treats our packaged build like an unpackaged dev build.
export const SELF_BUILT_UPDATES_OFF = true
