import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface CollapsibleProps {
  open: boolean;
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  id?: string;
}

export function Collapsible({
  open,
  children,
  className,
  innerClassName,
  id,
}: CollapsibleProps): React.JSX.Element {
  const [rendered, setRendered] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const frameRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (open) {
      setRendered(true);
      if (typeof window !== "undefined" && typeof requestAnimationFrame === "function") {
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = requestAnimationFrame(() => {
            frameRef.current = null;
            setExpanded(true);
          });
        });
      } else {
        setExpanded(true);
      }
    } else {
      setExpanded(false);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setRendered(false);
      }, 220);
    }

    return () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open]);

  return (
    <div
      id={id}
      className={cn("ui-collapsible", className)}
      data-open={expanded ? "true" : "false"}
      aria-hidden={!open}
      inert={!open}
    >
      <div className={cn("ui-collapsible-inner", innerClassName)}>
        {rendered ? children : null}
      </div>
    </div>
  );
}
