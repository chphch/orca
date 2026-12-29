import { listPairedPortForwards } from '../ports/paired-forwards/paired-port-forwards'
import { deriveAvccUrlFromStreamUrl } from './serve-sim-detached-session'

/** Whether a URL goes through a forward this desktop runs; a pane can't point main at any other address. */
export function isPairedForwardUrl(raw: string, protocol: 'http:' | 'ws:'): boolean {
  if (!URL.canParse(raw)) {
    return false
  }
  const url = new URL(raw)
  const port = Number(url.port)
  return (
    url.protocol === protocol &&
    url.hostname === '127.0.0.1' &&
    listPairedPortForwards().some((entry) => entry.localPort === port)
  )
}

/** The H.264 URL of a paired server's simulator, through a forward this desktop runs, else null. */
export function pairedForwardAvccUrl(streamUrl: string | undefined): string | null {
  return streamUrl && isPairedForwardUrl(streamUrl, 'http:')
    ? (deriveAvccUrlFromStreamUrl(new URL(streamUrl).toString()) ?? null)
    : null
}
