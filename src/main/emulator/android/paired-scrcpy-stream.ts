import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import WebSocket, { WebSocketServer } from 'ws'
import { z } from 'zod'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import { errorMessage } from '#shared/errors/error-message'
import { scrcpyVideoRegistry } from '../scrcpy-video-registry'
import { parseH264SpsPictureSize, type H264PictureSize } from './h264-sps-picture-size'
import { claimScrcpyUhidKeyboard, createScrcpyUhidKeyboard } from './scrcpy-uhid-keyboard'

// One loopback socket carries a scrcpy session to a paired desktop, which reaches it through its port
// forward. Server to desktop: one text message (PairedStreamMeta), then per video packet a flag byte
// and its bytes. Desktop to server: one scrcpy control message per binary message.

const CONFIG_FLAG = 1
const KEY_FRAME_FLAG = 2
// About 4 s of video; a viewer further behind skips to the next keyframe.
const MAX_BACKLOG_BYTES = 4 * 1024 * 1024
// Above scrcpy's own 256 KiB control message limit.
const MAX_CONTROL_BYTES = 512 * 1024
const CONNECT_TIMEOUT_MS = 10_000

const PairedStreamMeta = lazyZodSchema(() =>
  z.object({
    codecId: z.string(),
    width: z.number(),
    height: z.number(),
    uhidKeyboard: z.boolean()
  })
)

export type PairedScrcpyServer = { url: string; close: () => void }

/** Serves a device's running scrcpy session at a secret loopback URL. */
export async function servePairedScrcpyStream(deviceId: string): Promise<PairedScrcpyServer> {
  const path = `/${randomUUID()}`
  const server = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    path,
    maxPayload: MAX_CONTROL_BYTES,
    perMessageDeflate: false,
    // Browsers always send an origin; the paired desktop's main process never does.
    verifyClient: ({ req }: { req: { headers: { origin?: string } } }) => !req.headers.origin
  })
  server.on('connection', (socket) => streamToViewer(deviceId, socket))
  await once(server, 'listening')
  server.on('error', (error) => console.warn('[emulator] Android stream server:', error.message))
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('The Android stream has no local port.')
  }
  return {
    url: `ws://127.0.0.1:${address.port}${path}`,
    close: () => {
      for (const socket of server.clients) {
        socket.terminate()
      }
      server.close()
    }
  }
}

function streamToViewer(deviceId: string, socket: WebSocket): void {
  let backlogLimit = Infinity
  let behind = false
  const unsubscribe = scrcpyVideoRegistry.subscribe(
    deviceId,
    (event) => {
      if (event.type === 'end') {
        socket.close()
        return
      }
      if (event.type === 'meta') {
        const uhidKeyboard = scrcpyVideoRegistry.control(deviceId)?.uhidKeyboard === true
        socket.send(JSON.stringify({ ...event.meta, uhidKeyboard }))
        return
      }
      const { config, keyFrame, bytes } = event.frame
      if (!config && (keyFrame || !behind)) {
        behind = socket.bufferedAmount > backlogLimit
      }
      if (config || !behind) {
        const flags = (config ? CONFIG_FLAG : 0) | (keyFrame ? KEY_FRAME_FLAG : 0)
        socket.send(Buffer.concat([Buffer.of(flags), new Uint8Array(bytes)]))
      }
    },
    { remote: true }
  )
  // The replayed keyframe and deltas are not lag.
  backlogLimit = socket.bufferedAmount + MAX_BACKLOG_BYTES
  socket.on('message', (data, isBinary) => {
    if (isBinary && Buffer.isBuffer(data)) {
      scrcpyVideoRegistry.control(deviceId)?.sendControl(data)
    }
  })
  socket.on('error', () => socket.terminate())
  socket.on('close', unsubscribe)
}

/** Registers a paired server's device under its forwarded stream URL, so this desktop's pane shows and
 *  drives it like a local one. */
export function connectPairedScrcpyStream(forwardedUrl: string): void {
  const deviceId = forwardedUrl
  if (scrcpyVideoRegistry.has(deviceId)) {
    return
  }
  const socket = new WebSocket(forwardedUrl, {
    perMessageDeflate: false,
    handshakeTimeout: CONNECT_TIMEOUT_MS
  })
  socket.binaryType = 'arraybuffer'
  let ended = false
  scrcpyVideoRegistry.register(deviceId, () => {
    ended = true
    socket.close()
  })
  let size: H264PictureSize | null = null
  const control = {
    uhidKeyboard: false,
    videoSize: () => size,
    sendControl: (message: Buffer): boolean => {
      if (socket.readyState !== WebSocket.OPEN) {
        return false
      }
      socket.send(message)
      return true
    }
  }
  scrcpyVideoRegistry.attachControl(deviceId, control)
  const readMessage = (data: WebSocket.RawData): void => {
    if (data instanceof ArrayBuffer) {
      const flags = new Uint8Array(data)[0]
      const bytes = data.slice(1)
      const config = (flags & CONFIG_FLAG) !== 0
      if (config) {
        size = parseH264SpsPictureSize(Buffer.from(bytes)) ?? size
      }
      const keyFrame = (flags & KEY_FRAME_FLAG) !== 0
      scrcpyVideoRegistry.pushFrame(deviceId, { config, keyFrame, pts: '0', bytes })
      return
    }
    const { uhidKeyboard, ...meta } = PairedStreamMeta.parse(JSON.parse(data.toString()))
    control.uhidKeyboard = uhidKeyboard
    // Not at the first key: a slow device drops what is typed before it has taken in the keyboard.
    if (uhidKeyboard && claimScrcpyUhidKeyboard(control)) {
      createScrcpyUhidKeyboard(control)
    }
    size = { width: meta.width, height: meta.height }
    scrcpyVideoRegistry.pushMeta(deviceId, meta)
  }
  socket.on('message', (data) => {
    if (ended) {
      return
    }
    try {
      readMessage(data)
    } catch (error) {
      console.warn('[emulator] unreadable paired Android stream:', errorMessage(error))
      socket.terminate()
    }
  })
  socket.on('error', (error) => console.warn('[emulator] paired Android stream:', error.message))
  socket.on('close', () => {
    // A closed stream's late event must not end the one that replaced it at the same URL.
    if (!ended) {
      scrcpyVideoRegistry.stop(deviceId)
    }
  })
}
