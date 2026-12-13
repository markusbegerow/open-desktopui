import { useTranslation } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { OpenWebUiModel } from "../lib/openWebUiClient";
import { useFloatingMenu } from "../lib/useFloatingMenu";

export interface ModelPickerProps {
  models: OpenWebUiModel[];
  selectedId: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
}

export default function ModelPicker({ models, selectedId, onSelect, disabled }: ModelPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { triggerRef, menuRef, style } = useFloatingMenu<HTMLButtonElement, HTMLDivElement>(
    open,
    () => setOpen(false),
    { axis: "vertical", placement: "auto", align: "right" }
  );

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const selectedModel = models.find((m) => m.id === selectedId);
  const label = selectedModel ? selectedModel.name : models.length === 0 ? t("ui.noModels") : t("ui.selectModel");

  return (
    <div className="picker-dropdown" ref={rootRef}>
      <button
        ref={triggerRef}
        className="picker-toggle"
        onClick={() => setOpen((v) => !v)}
        type="button"
        disabled={disabled || models.length === 0}
      >
        {label} ▾
      </button>
      {open && (
        <div ref={menuRef} className="picker-menu" style={style}>
          {models.map((m) => (
            <button
              key={m.id}
              className={`picker-option${m.id === selectedId ? " active" : ""}`}
              onClick={() => {
                onSelect(m.id);
                setOpen(false);
              }}
              type="button"
              title={m.description ?? undefined}
            >
              <span className="model-option-name">
                {m.name}
                {m.workspace && <span className="model-option-badge">{t("ui.preset")}</span>}
              </span>
              {m.description && <span className="model-option-description">{m.description}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
