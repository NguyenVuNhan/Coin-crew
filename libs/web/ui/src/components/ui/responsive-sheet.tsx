import type { CSSProperties, JSX, ReactNode, RefObject } from "react"
import { useEffect, useRef, useSyncExternalStore } from "react"
import { cn } from "../../lib/utils"
import { Button } from "./button"
import { Dialog, DialogContent, DialogTitle } from "./dialog"
import { Drawer, DrawerContent, DrawerTitle } from "./drawer"
import { useT } from "@cc/web-i18n"
import { isTextEntry, useKeyboard } from "@cc/web-util/useKeyboard"
import { fieldBoxTop } from "@cc/web-util/keepFocusedFieldVisible"
import { XIcon } from "lucide-react"

export interface ResponsiveSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  dismissible?: boolean /* default true */
  className?: string
  children: ReactNode
  /** Pinned bottom bar rendered after the scrolling body. */
  footer?: ReactNode
  /** Focus the first text field when the sheet opens. */
  autoFocusField?: boolean
  /** ID of the element describing the sheet/dialog body (`aria-describedby`). */
  describedBy?: string
  /** Optional element to focus when the sheet opens (wins over autoFocusField). */
  initialFocusRef?: RefObject<HTMLElement | null>
  /** Where focus goes when the sheet closes, when not back to the opener (e.g. the next field after a pick). */
  finalFocusRef?: RefObject<HTMLElement | null>
}

const MEDIA_QUERY = "(min-width: 640px) and (min-height: 500px)"
const AUTO_FOCUS_FIELD_SELECTOR =
  'input:not([type=hidden]):not([disabled]), textarea:not([disabled]), [contenteditable="true"]'

function subscribe(callback: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {}
  }
  const mql = window.matchMedia(MEDIA_QUERY)
  mql.addEventListener("change", callback)
  return () => {
    mql.removeEventListener("change", callback)
  }
}

function getSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true
  }
  return window.matchMedia(MEDIA_QUERY).matches
}

function getServerSnapshot(): boolean {
  return true
}

/** Whether the viewport is wide and tall enough for a dialog. */
export function useMinWidth640(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export function ResponsiveSheet({
  open,
  onOpenChange,
  title,
  dismissible = true,
  className,
  children,
  footer,
  autoFocusField = false,
  describedBy,
  initialFocusRef,
  finalFocusRef,
}: ResponsiveSheetProps): JSX.Element {
  const liveIsWide = useMinWidth640()
  const lockedIsWideRef = useRef<boolean | null>(null)
  if (open) {
    if (lockedIsWideRef.current === null) {
      lockedIsWideRef.current = liveIsWide
    }
  } else {
    lockedIsWideRef.current = null
  }
  const isWide = lockedIsWideRef.current ?? liveIsWide
  const t = useT()
  const contentRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const keyboard = useKeyboard(open && !isWide)

  // With the keyboard up, the space above it is short: bring the field being typed into to the top of the body, so
  // what it brings up (matches, an "add" row, a preview) shows under it instead of below the fold.
  useEffect(() => {
    if (!keyboard.open) return
    const body = bodyRef.current
    if (!body) return
    let rafId = 0
    const reveal = () => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        const field = document.activeElement
        if (!(field instanceof HTMLElement) || !body.contains(field) || !isTextEntry(field)) return
        const offset = fieldBoxTop(field) - body.getBoundingClientRect().top - 8
        if (Math.abs(offset) > 1) body.scrollTop += offset
      })
    }
    reveal()
    body.addEventListener("focusin", reveal)
    return () => {
      body.removeEventListener("focusin", reveal)
      cancelAnimationFrame(rafId)
    }
  }, [keyboard.open, keyboard.inset, keyboard.viewportTop])
  // Radix returns focus only to its own Trigger; these sheets open from app buttons, so remember the opener ourselves.
  const openerRef = useRef<HTMLElement | null>(null)
  if (open && openerRef.current === null && typeof document !== "undefined") {
    openerRef.current = document.activeElement as HTMLElement | null
  }
  const returnFocus = (e: Event) => {
    e.preventDefault()
    const target = finalFocusRef?.current ?? openerRef.current
    target?.focus()
    openerRef.current = null
  }
  const handleOpenAutoFocus = (e: Event) => {
    if (initialFocusRef?.current) {
      e.preventDefault()
      initialFocusRef.current.focus()
      return
    }
    const container =
      contentRef.current ?? (e.currentTarget instanceof HTMLElement ? e.currentTarget : null)
    const field = container?.querySelector<HTMLElement>(AUTO_FOCUS_FIELD_SELECTOR)
    if (!field) return
    e.preventDefault()
    field.focus()
  }

  if (isWide) {
    return (
      <Dialog open={open} onOpenChange={dismissible ? onOpenChange : () => {}}>
        <DialogContent
          ref={contentRef}
          showCloseButton={false}
          aria-describedby={describedBy}
          className={cn("flex max-h-[85dvh] flex-col sm:max-w-md", className)}
          onEscapeKeyDown={dismissible ? undefined : (e) => e.preventDefault()}
          onInteractOutside={dismissible ? undefined : (e) => e.preventDefault()}
          {...(autoFocusField || initialFocusRef ? { onOpenAutoFocus: handleOpenAutoFocus } : {})}
          onCloseAutoFocus={returnFocus}
        >
          <div className="flex shrink-0 items-center justify-between gap-2">
            <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
            {dismissible && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("common.close")}
                onClick={() => onOpenChange(false)}
              >
                <XIcon />
              </Button>
            )}
          </div>
          {/* pb-1/-mb-1: room for a pressed button's 1px drop and its focus ring, so a bottom button never makes the body scroll. */}
          {/* Thin scrollbar on a clear track, so it doesn't sit as a grey bar against the card's rounded corner. */}
          <div className="-mx-6 -mb-1 min-h-0 flex-1 overflow-y-auto px-6 pb-1 [scrollbar-width:thin] [scrollbar-color:var(--border)_transparent]">
            {children}
          </div>
          {footer && <div className="fsl-sheet__footer shrink-0 pt-2">{footer}</div>}
        </DialogContent>
      </Dialog>
    )
  }

  // Keyboard up on a short screen: the footer scrolls with the body instead of holding a slot, so the body isn't a
  // sliver. With room to spare it stays pinned, so Save is in reach while typing.
  const available =
    keyboard.open && typeof window !== "undefined"
      ? window.innerHeight - keyboard.inset - keyboard.viewportTop
      : Infinity
  const compact = keyboard.open && available < 360

  const expandedStyle: CSSProperties | undefined = keyboard.open
    ? {
        top: `calc(env(safe-area-inset-top, 0px) + ${keyboard.viewportTop + 8}px)`,
        bottom: `${keyboard.inset}px`,
        maxHeight: "none",
        marginTop: 0,
      }
    : undefined

  return (
    <Drawer
      open={open}
      onOpenChange={dismissible ? onOpenChange : () => {}}
      dismissible={dismissible}
      repositionInputs={false}
      autoFocus
    >
      <DrawerContent
        ref={contentRef}
        aria-describedby={describedBy}
        data-keyboard-open={keyboard.open ? "" : undefined}
        data-expanded={keyboard.open ? "" : undefined}
        data-compact={compact ? "" : undefined}
        style={expandedStyle}
        // With the keyboard up the card expands to fill the space above it: 8px strip at top, flush on the keyboard.
        className={cn(
          keyboard.open &&
            "pb-0 before:inset-x-0 before:top-0 before:bottom-0 before:rounded-b-none",
          className,
        )}
        {...(autoFocusField || initialFocusRef ? { onOpenAutoFocus: handleOpenAutoFocus } : {})}
        onCloseAutoFocus={returnFocus}
      >
        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-2 px-4",
            compact ? "pt-2 pb-1" : "pt-4 pb-2",
          )}
        >
          <DrawerTitle className="text-lg font-semibold">{title}</DrawerTitle>
          {dismissible && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("common.close")}
              onClick={() => onOpenChange(false)}
            >
              <XIcon />
            </Button>
          )}
        </div>
        <div
          ref={bodyRef}
          className={cn(
            "min-h-0 flex-1 overflow-y-auto px-4 scroll-pb-4 [scrollbar-width:thin] [scrollbar-color:var(--border)_transparent]",
            footer && !compact ? "pb-2" : "pb-6",
          )}
        >
          {children}
          {footer && compact && <div className="fsl-sheet__footer pt-3">{footer}</div>}
        </div>
        {footer && !compact && (
          <div
            className={cn(
              "fsl-sheet__footer relative shrink-0 px-4 pt-3 before:pointer-events-none before:absolute before:inset-x-0 before:-top-4 before:h-4 before:bg-linear-to-t before:from-popover before:to-transparent",
              keyboard.open ? "pb-3" : "pb-[calc(1rem+env(safe-area-inset-bottom,0px))]",
            )}
          >
            {footer}
          </div>
        )}
      </DrawerContent>
    </Drawer>
  )
}
