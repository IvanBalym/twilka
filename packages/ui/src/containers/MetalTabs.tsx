import { useId, useState, type ReactNode } from "react";

export interface MetalTab {
  id: string;
  label: ReactNode;
  content: ReactNode;
}

/** Вкладки-закладки на верхней грани плиты: «Снаряжение | Рюкзак | Статы» */
export function MetalTabs({ tabs, value, onChange, defaultValue }: { tabs: MetalTab[]; value?: string; onChange?: (id: string) => void; defaultValue?: string }) {
  const [inner, setInner] = useState(defaultValue ?? tabs[0]?.id);
  const active = value ?? inner;
  const uid = useId();
  const select = (id: string) => {
    setInner(id);
    onChange?.(id);
  };
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <div className="wc-tabs">
      <div className="wc-tabs__list" role="tablist">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            id={`${uid}-tab-${t.id}`}
            className="wc-tab"
            role="tab"
            type="button"
            aria-selected={t.id === current?.id}
            aria-controls={`${uid}-panel`}
            tabIndex={t.id === current?.id ? 0 : -1}
            onClick={() => select(t.id)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
              select(next.id);
              document.getElementById(`${uid}-tab-${next.id}`)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id={`${uid}-panel`} role="tabpanel" aria-labelledby={current ? `${uid}-tab-${current.id}` : undefined}>
        {current?.content}
      </div>
    </div>
  );
}
