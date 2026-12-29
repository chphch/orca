import { afterEach, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { scrcpyVideoRegistry, type ScrcpyVideoEvent } from '../scrcpy-video-registry'
import {
  connectPairedScrcpyStream,
  servePairedScrcpyStream,
  type PairedScrcpyServer
} from './paired-scrcpy-stream'

const SERIAL = '127.0.0.1:5601'
let server: PairedScrcpyServer | undefined

afterEach(() => {
  server?.close()
  scrcpyVideoRegistry.stop(SERIAL)
})

const frame = (byte: number, flags: { config?: boolean; keyFrame?: boolean } = {}) => ({
  config: flags.config === true,
  keyFrame: flags.keyFrame === true,
  pts: '7',
  bytes: new Uint8Array([0, 0, 0, 1, byte]).buffer
})

it('carries video to a paired desktop and its control messages back, until the session ends', async () => {
  const sent: string[] = []
  scrcpyVideoRegistry.register(SERIAL, () => {})
  scrcpyVideoRegistry.attachControl(SERIAL, {
    uhidKeyboard: true,
    videoSize: () => null,
    sendControl: (message) => sent.push(message.toString('hex')) > 0
  })
  scrcpyVideoRegistry.pushMeta(SERIAL, { codecId: 'h264', width: 720, height: 1280 })
  scrcpyVideoRegistry.pushFrame(SERIAL, frame(1, { config: true }))
  scrcpyVideoRegistry.pushFrame(SERIAL, frame(2, { keyFrame: true }))
  server = await servePairedScrcpyStream(SERIAL)
  const { url } = server

  const seen: string[] = []
  connectPairedScrcpyStream(url)
  scrcpyVideoRegistry.subscribe(url, (event: ScrcpyVideoEvent) => {
    seen.push(
      event.type === 'frame'
        ? `${event.frame.config ? 'config' : event.frame.keyFrame ? 'key' : 'delta'}:${new Uint8Array(event.frame.bytes)[4]}`
        : event.type === 'meta'
          ? `meta:${event.meta.width}x${event.meta.height}`
          : 'end'
    )
  })
  await vi.waitFor(() => expect(seen).toEqual(['meta:720x1280', 'config:1', 'key:2']))
  scrcpyVideoRegistry.pushFrame(SERIAL, frame(3))
  await vi.waitFor(() => expect(seen.at(-1)).toBe('delta:3'))

  const control = scrcpyVideoRegistry.control(url)
  expect(control?.uhidKeyboard).toBe(true)
  expect(control?.videoSize()).toEqual({ width: 720, height: 1280 })
  control?.sendControl(Buffer.from([2, 0, 255]))
  // The device gets its keyboard (UHID_CREATE, 0c) before anything is typed.
  await vi.waitFor(() => expect(sent.map((hex) => hex.slice(0, 6))).toEqual(['0c0001', '0200ff']))
  // Copies on the device go to this computer's clipboard only while a pane here shows it.
  expect(scrcpyVideoRegistry.isWatched(SERIAL)).toBe(false)

  scrcpyVideoRegistry.stop(SERIAL)
  await vi.waitFor(() => expect(seen.at(-1)).toBe('end'))
  expect(scrcpyVideoRegistry.has(url)).toBe(false)
})

it('refuses a web page and a guessed address', async () => {
  scrcpyVideoRegistry.register(SERIAL, () => {})
  server = await servePairedScrcpyStream(SERIAL)
  const status = (url: string, origin?: string): Promise<number | undefined> =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket(url, { origin })
      socket.on('unexpected-response', (_request, response) => {
        resolve(response.statusCode)
        response.destroy()
      })
      socket.on('open', () => reject(new Error('accepted')))
      socket.on('error', () => {})
    })
  expect(await status(server.url, 'https://example.com')).toBe(401)
  expect(await status(new URL('/other', server.url).toString())).toBe(400)
})
