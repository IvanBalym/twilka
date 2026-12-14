import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import { StonePanel } from "../primitives/StonePanel";
import { WcButton } from "../primitives/WcButton";
import { WcIcon } from "../icons/WcIcon";
import { cx } from "../utils";
import { useDialogBehavior, usePresence } from "./overlay";

export interface ChainedModalProps {
  open: boolean;
  onClose?: () => void;
  title?: ReactNode;
  gold?: boolean;
  /** максимальная ширина плиты, px */
  width?: number;
  /** закрывать по тапу на затемнение */
  dismissible?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
}

function Chain({ side }: { side: "left" | "right" }) {
  return (
    <div className={`wc-chain wc-chain--${side}`} aria-hidden>
      <span className="wc-chain__hook" />
    </div>
  );
}

/**
 * Фирменное окно Warcraft III: каменная табличка падает сверху на двух цепях,
 * в нижней точке пружинит («натянулись цепи»), при закрытии уезжает вверх.
 * Для ключевых событий: алтарь, вход в данж, победа над боссом, настройки.
 */
export function ChainedModal({ open, onClose, title, gold, width, dismissible = true, footer, children, className }: ChainedModalProps) {
  const { mounted, closing } = usePresence(open, 260);
  const ref = useDialogBehavior(mounted && !closing, onClose);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(
    <div
      className={cx("wc-root wc-overlay", closing && "wc-overlay--closing")}
      onPointerDown={(e) => dismissible && e.target === e.currentTarget && onClose?.()}
    >
      <div
        ref={ref}
        className={cx("wc-chained", className)}
        style={width ? ({ "--width": `${width}px` } as CSSProperties) : undefined}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
      >
        <Chain side="left" />
        <Chain side="right" />
        <StonePanel
          title={title}
          gold={gold}
          action={
            onClose && (
              <WcButton icon iconSize={30} variant="stone" onClick={onClose} aria-label="Закрыть">
                <WcIcon name="close" size={16} />
              </WcButton>
            )
          }
        >
          <div className="wc-chained__body">{children}</div>
          {footer && <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 14, flexWrap: "wrap" }}>{footer}</div>}
        </StonePanel>
      </div>
    </div>,
    document.body,
  );
}
