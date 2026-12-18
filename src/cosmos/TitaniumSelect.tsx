// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md).
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { usePopupPosition } from "./popupPosition";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

interface TitaniumSelectProps<T extends string = string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  prefix?: string;
  placement?: "auto" | "below";
  className?: string;
}

export function TitaniumSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  prefix,
  placement,
  className,
}: TitaniumSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = usePopupPosition(open, 6, placement);
  const menuId = useId();
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));

  useEffect(() => {
    if (!mounted || open) return;
    const timer = window.setTimeout(() => setMounted(false), 170);
    return () => window.clearTimeout(timer);
  }, [mounted, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Scroll only the menu. scrollIntoView could also move the whole page.
    const menu = menuRef.current;
    const item = menu?.children[highlight] as HTMLElement | undefined;
    if (!menu || !item) return;
    if (item.offsetTop < menu.scrollTop) menu.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
    }
  }, [open, highlight, menuRef]);

  function openMenu() {
    setHighlight(selectedIndex);
    setMounted(true);
    setOpen(true);
  }

  function choose(index: number) {
    if (options[index]) onChange(options[index].value);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    switch (event.key) {
      case "ArrowDown": setHighlight((i) => Math.min(options.length - 1, i + 1)); break;
      case "ArrowUp": setHighlight((i) => Math.max(0, i - 1)); break;
      case "Home": setHighlight(0); break;
      case "End": setHighlight(options.length - 1); break;
      case "Enter":
      case " ": choose(highlight); break;
      case "Escape": setOpen(false); break;
      default: return;
    }
    event.preventDefault();
  }

  return (
    <div ref={wrapRef} className={`ti-select-wrap ${open ? "is-open" : ""} ${className ?? ""}`.trim()}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        className="ti-select-trigger"
        aria-label={ariaLabel}
        aria-describedby={`${menuId}-value`}
        aria-haspopup="listbox"
        aria-controls={mounted ? menuId : undefined}
        aria-activedescendant={open && options[highlight] ? `${menuId}-${highlight}` : undefined}
        aria-expanded={open}
        onKeyDown={handleKey}
        onClick={() => open ? setOpen(false) : openMenu()}
      >
        <span className="ti-select-label">
          {prefix && <span className="ti-select-prefix">{prefix}</span>}
          <span className="ti-select-values">
            {options.map((option, index) => (
              <span
                key={option.value}
                id={index === selectedIndex ? `${menuId}-value` : undefined}
                aria-hidden={index !== selectedIndex || undefined}
              >
                {option.label}
              </span>
            ))}
          </span>
        </span>
        <ChevronDown size={13} className="ti-select-chev" />
      </button>

      {mounted && (
        <div
          ref={menuRef}
          id={menuId}
          className={`ti-select-menu ${open ? "is-open" : "is-closing"}`}
          role="listbox"
          aria-label={ariaLabel}
          inert={!open}
          aria-hidden={!open}
        >
          {options.map((opt, index) => (
            <div
              key={opt.value}
              id={`${menuId}-${index}`}
              role="option"
              aria-selected={opt.value === value}
              className={`ti-select-item ${opt.value === value ? "is-selected" : ""} ${index === highlight ? "is-highlighted" : ""}`}
              onPointerMove={(event) => { if (event.pointerType === "mouse") setHighlight(index); }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              <span>{opt.label}</span>
              {opt.value === value && <Check size={12} className="ti-select-check" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
