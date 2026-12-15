import React, { useEffect, useRef, useState, type RefObject } from 'react'
import { Maximize, X, ZoomIn, ZoomOut } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { IMAGE_VIEWER_ZOOM_STEP } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import { usePanZoomViewport } from '@/components/editor/viewer-viewport/use-pan-zoom-viewport'
import { useViewerZoomCommands } from '@/components/editor/viewer-viewport/use-viewer-zoom-commands'
import { useImagePreviewCloseShortcut } from '@/components/editor/viewer-viewport/use-image-preview-close-shortcut'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { NativeChatVisualFrame } from './NativeChatVisualFrame'
import type { NativeChatVisualDocument } from './native-chat-visual-read-client'

/** The zoom view's actual size, as a multiple of the size the chat gave the visual: the view opens
 *  as large as fits up to it, and a click on the fitted visual zooms there. */
const NATIVE_CHAT_VISUAL_ZOOM_ACTUAL_SIZE = 2

const CURSOR_CLASS = {
  'zoom-in': 'cursor-zoom-in',
  'zoom-out': 'cursor-zoom-out',
  grab: 'cursor-grab',
  grabbing: 'cursor-grabbing'
} as const

function ToolbarButton({
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

/** A full-window view of a chat visual for reading small print: a second copy of the visual, laid
 *  out at the width the chat gave it and scaled as a whole, so a diagram fitted to its width grows
 *  with the zoom instead of refitting to it. */
export function NativeChatVisualZoomDialog({
  open,
  onOpenChange,
  document: visual,
  title,
  layoutWidth,
  themeScope
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  document: NativeChatVisualDocument
  title: string
  /** The width the chat laid the visual out at, in CSS pixels. */
  layoutWidth: number
  /** An element in the chat's appearance scope, so the copy wears the chat's theme. */
  themeScope: RefObject<Element | null>
}): React.JSX.Element {
  const openerRef = useRef<Element | null>(null)
  const close = (): void => onOpenChange(false)
  const contentRef = useImagePreviewCloseShortcut(close, open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        aria-describedby={undefined}
        showCloseButton={false}
        surface="media"
        onOpenAutoFocus={(event) => {
          // Dialogs without triggers need an explicit opener for focus restoration.
          openerRef.current = document.activeElement
          // Toolbar focus opens a tooltip that would consume the first Escape.
          if (event.currentTarget instanceof HTMLElement) {
            event.preventDefault()
            event.currentTarget.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const opener = openerRef.current
          // Do not reclaim focus from a replacement modal.
          if (
            opener instanceof HTMLElement &&
            opener.isConnected &&
            useAppStore.getState().activeModal === 'none'
          ) {
            opener.focus({ preventScroll: true })
          }
        }}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <NativeChatVisualZoomCanvas
          visual={visual}
          title={title}
          layoutWidth={layoutWidth}
          themeScope={themeScope}
          onClose={close}
        />
      </DialogContent>
    </Dialog>
  )
}

function NativeChatVisualZoomCanvas({
  visual,
  title,
  layoutWidth,
  themeScope,
  onClose
}: {
  visual: NativeChatVisualDocument
  title: string
  layoutWidth: number
  themeScope: RefObject<Element | null>
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const frameBoxRef = useRef<HTMLDivElement | null>(null)
  // The frame sizes its own height from what the visual reports; a transform leaves layout alone.
  const [layoutHeight, setLayoutHeight] = useState<number | null>(null)
  useEffect(() => {
    const box = frameBoxRef.current
    if (!box) {
      return
    }
    const observer = new ResizeObserver(() => {
      if (box.offsetHeight > 0) {
        setLayoutHeight(box.offsetHeight)
      }
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const content =
    layoutHeight === null
      ? null
      : {
          width: layoutWidth * NATIVE_CHAT_VISUAL_ZOOM_ACTUAL_SIZE,
          height: layoutHeight * NATIVE_CHAT_VISUAL_ZOOM_ACTUAL_SIZE
        }
  // Fitted content stays clear of the toolbar row above it, as in the image viewer.
  const panZoom = usePanZoomViewport({
    content,
    fitPadding: 96,
    actualSizeClickZoom: 2,
    zoomedDragPans: true,
    onClickOutsideContent: onClose
  })
  useViewerZoomCommands(panZoom, 'popup')
  const {
    setCanvas,
    canvasHandlers,
    cursor,
    offset,
    scale,
    canZoomOut,
    canZoomIn,
    isFitted,
    zoomBy,
    fit
  } = panZoom
  const contentCursor = cursor === 'zoom-in' || cursor === 'zoom-out' ? cursor : null

  return (
    <>
      <div
        ref={setCanvas}
        className={cn(
          'absolute inset-0 touch-none overflow-hidden',
          cursor && !contentCursor && CURSOR_CLASS[cursor]
        )}
        {...canvasHandlers}
      >
        {/* Why: the frame never takes the pointer, so wheel, pinch, drag and clicks reach the canvas;
            Chromium redraws a scaled frame at its scale, so text and vectors stay sharp. */}
        <div
          ref={frameBoxRef}
          className={cn(
            'absolute top-0 left-0 origin-top-left [&_iframe]:pointer-events-none',
            contentCursor ? CURSOR_CLASS[contentCursor] : 'pointer-events-none',
            !offset && 'invisible'
          )}
          style={{
            width: layoutWidth,
            transform: offset
              ? `translate(${offset.x}px, ${offset.y}px) scale(${scale * NATIVE_CHAT_VISUAL_ZOOM_ACTUAL_SIZE})`
              : undefined
          }}
        >
          <NativeChatVisualFrame
            document={visual}
            title={title}
            themeScope={themeScope}
            onRetired={onClose}
          />
        </div>
      </div>
      {/* These dialogs can open outside the app tooltip provider. */}
      <TooltipProvider>
        {/* Below the titlebar, clear of native window controls. */}
        <div className="pointer-events-none absolute inset-x-3 top-12 flex items-start gap-3">
          <span
            aria-hidden
            // A hit target, so a click on the title never reaches the canvas and closes it.
            className="pointer-events-auto min-w-0 truncate rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground shadow-xs"
          >
            {title}
          </span>
          <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-background p-0.5 shadow-xs">
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.zoomOut', 'Zoom out')}
              disabled={!canZoomOut}
              onClick={() => zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP)}
            >
              <ZoomOut />
            </ToolbarButton>
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.zoomIn', 'Zoom in')}
              disabled={!canZoomIn}
              onClick={() => zoomBy(IMAGE_VIEWER_ZOOM_STEP)}
            >
              <ZoomIn />
            </ToolbarButton>
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.fit', 'Fit to screen')}
              disabled={isFitted}
              onClick={fit}
            >
              <Maximize />
            </ToolbarButton>
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.close', 'Close')}
              onClick={onClose}
            >
              <X />
            </ToolbarButton>
          </div>
        </div>
      </TooltipProvider>
    </>
  )
}
