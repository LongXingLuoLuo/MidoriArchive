import type { ReactNode } from "react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  type DialogSize,
} from "@/web/components/ui";

export interface AdminModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg";
  footer?: ReactNode;
  bodyClassName?: string;
  children: ReactNode;
}

const SIZE_MAP: Record<NonNullable<AdminModalProps["size"]>, DialogSize> = {
  sm: "sm",
  md: "2xl",
  lg: "3xl",
};

export function AdminModal({
  open,
  onClose,
  title,
  subtitle,
  size = "md",
  footer,
  bodyClassName,
  children,
}: AdminModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent size={SIZE_MAP[size]} closeLabel="关闭弹窗">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {subtitle ? (
            <DialogDescription>{subtitle}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
        </DialogHeader>

        <DialogBody className={bodyClassName}>{children}</DialogBody>

        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}
