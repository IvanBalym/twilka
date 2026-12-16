import { useEffect, useRef, useState, type CSSProperties } from "react";
import { WcButton } from "../primitives/WcButton";
import { cx } from "../utils";

export type ChatChannel = "zone" | "party" | "system" | "combat";

export interface ChatMessage {
  id: string;
  channel: ChatChannel;
  author?: string;
  text: string;
  time?: string;
}

const CHANNELS: { id: ChatChannel | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "zone", label: "Channel" },
  { id: "party", label: "Party" },
  { id: "combat", label: "Combat" },
];

/** Чат и боевой лог: дымчатое стекло с металлическим кантом, сворачивается одной кнопкой */
export function MiniChatLog({
  messages,
  onSend,
  defaultCollapsed,
  width,
  logHeight,
  onAuthorClick,
}: {
  messages: ChatMessage[];
  onSend?: (text: string, channel: ChatChannel) => void;
  defaultCollapsed?: boolean;
  width?: number;
  logHeight?: number;
  onAuthorClick?: (author: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(!!defaultCollapsed);
  const [filter, setFilter] = useState<ChatChannel | "all">("all");
  const [text, setText] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const shown = messages.filter((m) => filter === "all" || m.channel === filter || m.channel === "system");

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown.length, collapsed]);

  const style = { ...(width ? { "--width": `${width}px` } : null), ...(logHeight ? { "--log-h": `${logHeight}px` } : null) } as CSSProperties;

  return (
    <div className="wc-chat" style={style}>
      <div className="wc-chat__head">
        {!collapsed &&
          CHANNELS.map((c) => (
            <button key={c.id} type="button" className="wc-chat__chan" aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
              {c.label}
            </button>
          ))}
        {collapsed && <span className="wc-muted" style={{ fontSize: 11 }}>{shown[shown.length - 1]?.text ?? "Chat"}</span>}
        <WcButton className="wc-chat__toggle" icon iconSize={24} variant="stone" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand chat" : "Collapse chat"}>
          <span style={{ fontSize: 11 }}>{collapsed ? "▴" : "▾"}</span>
        </WcButton>
      </div>
      {!collapsed && (
        <>
          <div ref={log} className="wc-chat__log">
            {shown.map((m) => (
              <div key={m.id} className={cx("wc-chat__msg", `wc-chat__msg--${m.channel}`)}>
                {m.time && <span className="wc-chat__time">{m.time}</span>}
                {m.author && (
                  <span className="wc-chat__author" onClick={() => onAuthorClick?.(m.author!)} role={onAuthorClick ? "button" : undefined}>
                    {m.channel === "party" ? "[Party] " : ""}
                    {m.author}:
                  </span>
                )}
                {m.text}
              </div>
            ))}
          </div>
          {onSend && (
            <form
              className="wc-chat__form"
              onSubmit={(e) => {
                e.preventDefault();
                const t = text.trim();
                if (!t) return;
                onSend(t, filter === "party" ? "party" : "zone");
                setText("");
              }}
            >
              <input className="wc-input" value={text} maxLength={200} placeholder={filter === "party" ? "Message your party…" : "Message the channel…"} onChange={(e) => setText(e.target.value)} />
              <WcButton size="sm" type="submit">
                ➤
              </WcButton>
            </form>
          )}
        </>
      )}
    </div>
  );
}
