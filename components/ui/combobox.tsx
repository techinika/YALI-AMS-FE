"use client";

import React, {
  useState,
  useRef,
  useMemo,
  useCallback,
  useEffect,
  useId,
} from "react";
import { Check, ChevronDown, X } from "lucide-react";

type Option = { id: string; name: string };

type ComboboxProps = {
  label: string;
  id?: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  helperText?: string;
  disabled?: boolean;
  searchable?: boolean;
  clearable?: boolean;
};

export const Combobox = React.memo(
  ({
    label,
    id,
    options,
    value,
    onChange,
    placeholder,
    required = false,
    error,
    helperText,
    disabled = false,
    searchable = true,
    clearable = true,
  }: ComboboxProps) => {
    const generatedId = useId();
    const controlId = id || generatedId;
    const listboxId = `${controlId}-listbox`;
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const [highlightIdx, setHighlightIdx] = useState(-1);

    const selected = useMemo(
      () => options.find((o) => o.id === value),
      [options, value],
    );

    const filtered = useMemo(() => {
      if (!search || !searchable) return options;
      const q = search.toLowerCase();
      return options.filter((o) => o.name.toLowerCase().includes(q));
    }, [options, search, searchable]);

    useEffect(() => {
      if (open) setHighlightIdx(-1);
    }, [open]);

    useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (
          containerRef.current &&
          !containerRef.current.contains(e.target as Node)
        ) {
          setOpen(false);
          setSearch("");
        }
      };
      document.addEventListener("mousedown", handleClickOutside);
      return () =>
        document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const selectOption = useCallback(
      (opt: Option) => {
        onChange(opt.id);
        setOpen(false);
        setSearch("");
        inputRef.current?.blur();
      },
      [onChange],
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        if (!open) {
          if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            setOpen(true);
            e.preventDefault();
          }
          return;
        }
        switch (e.key) {
          case "ArrowDown":
            e.preventDefault();
            setHighlightIdx((i) => Math.min(i + 1, filtered.length - 1));
            break;
          case "ArrowUp":
            e.preventDefault();
            setHighlightIdx((i) => Math.max(i - 1, 0));
            break;
          case "Enter":
            e.preventDefault();
            if (highlightIdx >= 0 && filtered[highlightIdx]) {
              selectOption(filtered[highlightIdx]);
            }
            break;
          case "Escape":
            setOpen(false);
            setSearch("");
            break;
        }
      },
      [open, filtered, highlightIdx, selectOption],
    );

    const handleClear = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        onChange("");
        setSearch("");
        inputRef.current?.focus();
      },
      [onChange],
    );

    const handleContainerClick = useCallback(() => {
      if (!disabled) {
        setOpen((prev) => !prev);
        if (!open) inputRef.current?.focus();
      }
    }, [disabled, open]);

    const helperTextToShow = helperText && helperText !== error ? helperText : undefined;

    return (
      <div className="flex flex-col w-full" ref={containerRef}>
        <label htmlFor={controlId} className="text-sm font-medium text-foreground mb-1.5">
          {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
        </label>
        <div className="relative">
          <div
            id={controlId}
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-haspopup="listbox"
            aria-invalid={Boolean(error)}
            aria-required={required}
            tabIndex={disabled || (searchable && open) ? -1 : 0}
            onKeyDown={handleKeyDown}
            className={`flex items-center border rounded-lg px-3 py-2 cursor-pointer min-h-[44px] sm:min-h-[40px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30
              ${error ? "border-red-500" : "border-input"}
              ${disabled ? "bg-muted cursor-not-allowed text-muted-foreground" : "bg-card hover:border-foreground/30"}
            `}
            onClick={handleContainerClick}
          >
            {searchable && open ? (
              <input
                id={`${controlId}-search`}
                aria-label={`Search ${label}`}
                ref={inputRef}
                type="text"
                className="flex-1 outline-none bg-transparent text-base md:text-sm text-foreground min-w-0"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type to search..."
                autoFocus
              />
            ) : (
              <span
                className={`flex-1 text-sm truncate ${
                  selected ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {selected ? selected.name : placeholder || `Select ${label}`}
              </span>
            )}

            <div className="flex items-center gap-1 ml-1 shrink-0">
              {clearable && value && !disabled && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label={`Clear ${label}`}
                  className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
              <ChevronDown
                size={16}
                aria-hidden="true"
                className={`text-muted-foreground transition-transform ${
                  open ? "rotate-180" : ""
                }`}
              />
            </div>
          </div>

          {open && !disabled && (
            <div
              id={listboxId}
              role="listbox"
              ref={listRef}
              className="absolute z-50 mt-1 w-full max-h-60 overflow-auto rounded-lg border border-border bg-card shadow-lg"
              onKeyDown={handleKeyDown}
            >
              {filtered.length === 0 ? (
                <div className="px-3 py-6 text-sm text-muted-foreground text-center">
                  No results found
                </div>
              ) : (
                filtered.map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={value === opt.id}
                    className={`w-full text-left flex items-center gap-2 px-3 py-2.5 sm:py-2 text-sm cursor-pointer transition-colors
                      ${
                        idx === highlightIdx
                          ? "bg-primary/10 text-primary"
                          : "hover:bg-accent"
                      }
                      ${value === opt.id ? "font-medium text-primary" : "text-foreground"}
                    `}
                    onClick={() => selectOption(opt)}
                    onMouseEnter={() => setHighlightIdx(idx)}
                  >
                    <span className="flex-1 truncate">{opt.name}</span>
                    {value === opt.id && (
                      <Check size={14} className="text-primary shrink-0" aria-hidden="true" />
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        {helperTextToShow && (
          <p className="text-xs mt-1.5 text-muted-foreground">{helperTextToShow}</p>
        )}
        {error && (
          <p className="text-xs mt-1.5 text-red-600" role="alert">{error}</p>
        )}
      </div>
    );
  },
);

Combobox.displayName = "Combobox";
