import {
  createContext,
  useContext,
  useRef,
  type ComponentProps,
  type RefObject,
} from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

interface DialogFocusReturnContextValue {
  returnFocusRef: RefObject<HTMLElement | null>;
}

const DialogFocusReturnContext =
  createContext<DialogFocusReturnContextValue | null>(null);

export type DialogProps = ComponentProps<typeof DialogPrimitive.Root>;

export function Dialog({ open, ...props }: DialogProps) {
  const wasOpenRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const contextValueRef = useRef<DialogFocusReturnContextValue>({
    returnFocusRef,
  });

  // 受控模式：在打开瞬间（React commit 执行弹窗内 autoFocus 之前）同步记录当前焦点元素
  if (open === true && !wasOpenRef.current) {
    wasOpenRef.current = true;
    if (typeof document !== "undefined") {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement
      ) {
        returnFocusRef.current = active;
      } else {
        returnFocusRef.current = null;
      }
    }
  } else if (open === false) {
    wasOpenRef.current = false;
  }

  return (
    <DialogFocusReturnContext.Provider value={contextValueRef.current}>
      <DialogPrimitive.Root open={open} {...props} />
    </DialogFocusReturnContext.Provider>
  );
}

export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export function DialogOverlay({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "ui-overlay-motion fixed inset-0 z-50 bg-overlay backdrop-blur-[2px]",
        className,
      )}
      {...props}
    />
  );
}

const DIALOG_SIZE_CLASSES = {
  sm: "max-w-md",
  default: "max-w-lg",
  lg: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
} as const;

export type DialogSize = keyof typeof DIALOG_SIZE_CLASSES;

export interface DialogContentProps
  extends ComponentProps<typeof DialogPrimitive.Content> {
  size?: DialogSize;
  showCloseButton?: boolean;
  closeLabel?: string;
}

export function DialogContent({
  className,
  children,
  size = "default",
  showCloseButton = true,
  closeLabel = "关闭",
  onCloseAutoFocus,
  ...props
}: DialogContentProps) {
  const focusReturnCtx = useContext(DialogFocusReturnContext);

  const handleCloseAutoFocus: NonNullable<
    DialogContentProps["onCloseAutoFocus"]
  > = (event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented || !focusReturnCtx) return;

    const target = focusReturnCtx.returnFocusRef.current;
    focusReturnCtx.returnFocusRef.current = null;
    if (target && target.isConnected) {
      event.preventDefault();
      target.focus();
    }
  };

  return (
    <DialogPortal>
      <DialogOverlay />
      <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
        <DialogPrimitive.Content
          data-slot="dialog-content"
          onCloseAutoFocus={handleCloseAutoFocus}
          className={cn(
            "ui-dialog-motion pointer-events-auto relative flex max-h-[88vh] sm:max-h-[85vh] w-full flex-col overflow-hidden",
            "rounded-card border border-line bg-surface text-ink shadow-drawer outline-none",
            DIALOG_SIZE_CLASSES[size],
            className,
          )}
          {...props}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close
              aria-label={closeLabel}
              className={cn(
                "absolute top-3 right-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-control",
                "text-ink-muted cursor-pointer transition-[background-color,color] duration-150 ease-out",
                "hover:bg-surface-muted hover:text-ink",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              )}
            >
              <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </div>
    </DialogPortal>
  );
}

export function DialogHeader({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "flex shrink-0 flex-col gap-1 border-b border-line bg-surface px-4 py-3.5 pr-12 sm:px-6 sm:py-4 sm:pr-14",
        className,
      )}
      {...props}
    />
  );
}

export function DialogBody({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        "min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5",
        className,
      )}
      {...props}
    />
  );
}

export function DialogFooter({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-muted px-4 py-3 sm:px-6 sm:py-3.5",
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "text-base font-semibold leading-snug tracking-tight text-ink",
        className,
      )}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-xs sm:text-sm leading-relaxed text-ink-secondary", className)}
      {...props}
    />
  );
}
