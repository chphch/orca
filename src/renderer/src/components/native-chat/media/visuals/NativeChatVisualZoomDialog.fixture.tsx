import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { NativeChatVisualZoomDialog } from './NativeChatVisualZoomDialog'
import type { NativeChatVisualDocument } from './native-chat-visual-read-client'

const box = (x: number, y: number, title: string, detail: string): string =>
  [
    `<rect x="${x}" y="${y}" width="320" height="120" rx="12" class="box"/>`,
    `<text x="${x + 20}" y="${y + 44}" class="t b">${title}</text>`,
    `<text x="${x + 20}" y="${y + 76}" class="m">${detail}</text>`
  ].join('')

// Drawn the way agents draw diagrams: an SVG fitted to the frame's width, labels in viewBox units,
// so at chat width the 11-unit labels come out a few pixels tall.
const DIAGRAM: NativeChatVisualDocument = {
  revision: 'fixture-visual-zoom',
  path: '/tmp/architecture.html',
  hasLocalImages: false,
  html: [
    '<style>svg{width:100%;height:auto;display:block}',
    '.box{fill:var(--card,#fff);stroke:var(--border,#d4d4d8)}',
    '.t{fill:var(--foreground,#171717);font-size:14px}.b{font-weight:700}',
    '.m{fill:var(--muted-foreground,#6b7280);font-size:11px}',
    '.a{stroke:var(--muted-foreground,#6b7280);stroke-width:2;fill:none}',
    'p{margin:8px 0 0;font-size:13px}</style>',
    '<svg viewBox="0 0 1180 300" role="img" aria-label="Phone, server and lab GPU">',
    box(40, 40, 'Phone app', 'Pinch to zoom the copy'),
    box(430, 40, 'Orca server', 'Relays the visual to every client'),
    box(820, 40, 'Lab GPU queue', 'Runs the experiment, writes the plot'),
    '<path d="M360 100H430M750 100H820" class="a"/>',
    '<text x="40" y="230" class="m">Small print that is hard to read inline: 10.0.0.12:7777 → relay → device</text>',
    '</svg><p>The caption under the diagram is ordinary page text.</p>'
  ].join('')
}

const scope = { current: null }

// The visual reports its height once its frame loads; the view refits to it.
const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** As it opens: the chat-width layout, fitted to the window at up to twice its size. */
export const opened = defineFixture({
  width: 1280,
  render: () => (
    <NativeChatVisualZoomDialog
      open
      onOpenChange={() => {}}
      document={DIAGRAM}
      title="architecture.html"
      layoutWidth={600}
      themeScope={scope}
    />
  ),
  interact: () => settle(500)
})

/** After two Zoom in steps: the same layout scaled further, labels redrawn at the new size. */
export const zoomedIn = defineFixture({
  width: 1280,
  render: opened.render,
  interact: async () => {
    await settle(500)
    for (let step = 0; step < 2; step += 1) {
      document.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')?.click()
      await settle(100)
    }
  }
})
