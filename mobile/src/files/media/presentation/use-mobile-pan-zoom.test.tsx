import type React from 'react'
import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { PanZoomPoint } from '../../../../../src/shared/document-preview/pan-zoom-view'
import { useMobilePanZoom, type MobilePanZoom } from './use-mobile-pan-zoom'

vi.mock('../../../navigation/use-back-claim', () => ({ useBackClaim: () => {} }))

const viewport = { width: 393, height: 852 }
const content = { width: 1000, height: 3000 }
const insets = { top: 119, right: 0, bottom: 34, left: 0 }

let renderer: ReactTestRenderer | null = null
let panZoom: MobilePanZoom | null = null
let clock = 0

afterEach(() => {
  act(() => renderer?.unmount())
  vi.unstubAllGlobals()
  renderer = null
  panZoom = null
})

/** An image under the viewer's controls or, given a height, a document that can still change it. */
function Probe({ documentHeight }: { documentHeight?: number }): null {
  const image = documentHeight === undefined
  panZoom = useMobilePanZoom(
    image ? content : { width: content.width, height: documentHeight },
    false,
    image ? insets : undefined,
    null,
    !image
  )
  return null
}

function mount(documentHeight?: number): void {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly onResize: () => void) {}
      observe(): void {
        this.onResize()
      }
      disconnect(): void {}
    }
  )
  act(() => {
    renderer = create(createElement(Probe, { documentHeight }))
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the hook reads only clientWidth and clientHeight of the canvas.
  const canvas = { clientWidth: viewport.width, clientHeight: viewport.height } as HTMLDivElement
  act(() => panZoom?.setCanvas(canvas))
}

function pointer(type: string, at: PanZoomPoint, id = 1): React.PointerEvent<HTMLDivElement> {
  clock += 50
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the hook reads only these fields of a pointer event.
  return {
    type,
    pointerId: id,
    clientX: at.x,
    clientY: at.y,
    timeStamp: clock,
    currentTarget: {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      setPointerCapture: () => {}
    }
  } as unknown as React.PointerEvent<HTMLDivElement>
}

function contentPointAt(at: PanZoomPoint): PanZoomPoint {
  const { offset, scale } = panZoom!
  return { x: (at.x - offset!.x) / scale, y: (at.y - offset!.y) / scale }
}

function drag(from: PanZoomPoint, to: PanZoomPoint): void {
  act(() => panZoom!.handlers.onPointerDown?.(pointer('pointerdown', from)))
  act(() => panZoom!.handlers.onPointerMove?.(pointer('pointermove', to)))
  act(() => panZoom!.handlers.onPointerUp?.(pointer('pointerup', to)))
}

function doubleTap(at: PanZoomPoint): void {
  drag(at, at)
  drag(at, at)
}

/** Two fingers beside `middle`, spread from `start` to `end` pixels apart. */
function pinch(middle: PanZoomPoint, start: number, end: number): void {
  const finger = (id: number, gap: number): PanZoomPoint => ({
    x: middle.x + (id === 1 ? -gap / 2 : gap / 2),
    y: middle.y
  })
  for (const id of [1, 2]) {
    act(() => panZoom!.handlers.onPointerDown?.(pointer('pointerdown', finger(id, start), id)))
  }
  for (const id of [1, 2]) {
    act(() => panZoom!.handlers.onPointerMove?.(pointer('pointermove', finger(id, end), id)))
  }
  for (const id of [1, 2]) {
    act(() => panZoom!.handlers.onPointerUp?.(pointer('pointerup', finger(id, end), id)))
  }
}

function resizeTo(documentHeight: number): void {
  act(() => renderer!.update(createElement(Probe, { documentHeight })))
}

it('double-tap after a drag at fit zooms around the content under the finger', () => {
  mount()
  const fittedTop = panZoom!.offset!.y
  drag({ x: 196, y: 400 }, { x: 196, y: 600 })
  expect(panZoom!.offset!.y).toBeGreaterThan(fittedTop)

  const tapAt = { x: 196, y: 300 }
  const before = contentPointAt(tapAt)
  doubleTap(tapAt)

  expect(panZoom!.scale).toBeGreaterThan(viewport.height / content.height)
  expect(contentPointAt(tapAt).x).toBeCloseTo(before.x)
  expect(contentPointAt(tapAt).y).toBeCloseTo(before.y)
})

it('keeps the zoomed-in place when a document grows, and zooms on from there', () => {
  mount(3_000)
  const middle = { x: 196, y: 400 }
  doubleTap(middle)
  pinch(middle, 100, 150)
  const { scale, offset } = panZoom!
  expect(scale).toBeCloseTo(1.5)

  resizeTo(12_000)
  expect(panZoom!.scale).toBeCloseTo(1.5)
  expect(panZoom!.offset!.x).toBeCloseTo(offset!.x)
  expect(panZoom!.offset!.y).toBeCloseTo(offset!.y)

  pinch(middle, 100, 120)
  expect(panZoom!.scale).toBeCloseTo(1.8)
})

it('stays where a shrink moved it when a document grows back', () => {
  mount(3_000)
  doubleTap({ x: 196, y: 400 })
  drag({ x: 196, y: 800 }, { x: 196, y: -5_000 })
  resizeTo(1_500)
  const shown = panZoom!.offset!.y

  resizeTo(3_000)

  expect(panZoom!.scale).toBeCloseTo(1)
  expect(panZoom!.offset!.y).toBeCloseTo(shown)
})
