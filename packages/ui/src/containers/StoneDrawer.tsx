import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import { StonePanel } from "../primitives/StonePanel";
import { WcButton } from "../primitives/WcButton";
import { WcIcon } from "../icons/WcIcon";
import { cx } from "../utils";
import { useDialogBehavior, usePresence } from "./overlay";

export interface StoneDrawerProps {
  open: boolean;
  onClose?: () => void;
  title?: ReactNode;
  /** снизу (по умолчанию, удобно большим пальцем) или сверху */
  side?: "bottom" | "top";
  width?: number;
  gold?: boolean;
  children?: ReactNode;
}

/**
 * Выдвижная плита для частых окон (инвентарь, сиквенс, книга форм):
 * не закрывает героя целиком и не мешает быстро вернуться в бой.
 */
export function StoneDrawer({ open, onClose, title, side = "bottom", width, gold, children }: StoneDrawerProps) {
  const { mounted, closing } = usePresence(open, 230);
  const ref = useDialogBehavior(mounted && !closing, onClose);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(
    <div
      className={cx("wc-root wc-overlay wc-drawer-overlay", side === "top" && "wc-drawer--top", closing && "wc-overlay--closing")}
      onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div
        ref={ref}
        className="wc-drawer"
        style={width ? ({ "--width": `${width}px` } as CSSProperties) : undefined}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
      >
        <StonePanel
          title={title}
          gold={gold}
          plain
          action={
            onClose && (
              <WcButton icon iconSize={30} variant="stone" onClick={onClose} aria-label="Закрыть">
                <WcIcon name="close" size={16} />
              </WcButton>
            )
          }
        >
          <div className="wc-chained__body">{children}</div>
        </StonePanel>
      </div>
    </div>,
    document.body,
  );
}
