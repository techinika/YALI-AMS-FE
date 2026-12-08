"use client";

import { X, ChevronDown } from "lucide-react";
import React, { useEffect, useRef, useState, useMemo, useCallback, useId } from "react";

type Option = {
  id: string;
  name: string;
};

type Props = {
  label?: string;
  options: Option[];
  value: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: string;
};

export const MultiSelectSearch: React.FC<Props> = React.memo(
  ({
    label,
    options,
    value,
    onChange,
    placeholder = "Search and select...",
    disabled,
    error,
  }) => {
    const inputId = useId();
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);

    const selectedOptions = useMemo(
      () => options.filter((o) => value.includes(o.id)),
      [options, value],
    );

    const filteredOptions = useMemo(() => {
      if (!options) return [];
      const searchLower = search.toLowerCase();
      return options.filter(
        (o) => o?.name.toLowerCase().includes(searchLower) && !value.includes(o.id),
      );
    }, [options, search, value]);

    const handleClickOutside = useCallback((e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }, []);

    useEffect(() => {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [handleClickOutside]);

    const addValue = useCallback(
      (val: string) => {
        onChange([...value, val]);
        setSearch("");
      },
      [onChange, value],
    );

    const removeValue = useCallback(
      (val: string) => {
        onChange(value.filter((v) => v !== val));
      },
      [onChange, value],
    );

    const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
      setOpen(true);
    }, []);

    const handleContainerClick = useCallback(() => {
      if (!disabled) setOpen(true);
    }, [disabled]);

    return (
      <div className="w-full relative" ref={containerRef}>
        {label && (
          <label htmlFor={inputId} className="block text-sm font-medium text-foreground mb-1.5">
            {label}
          </label>
        )}

        <div
          className={`relative border rounded-lg px-3 py-2 min-h-[44px] flex flex-wrap gap-1.5 items-center cursor-text bg-card transition-colors
          ${error ? "border-red-500" : "border-input focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30"}
          ${disabled ? "bg-muted cursor-not-allowed" : ""}
        `}
          onClick={handleContainerClick}
        >
          {selectedOptions.map((opt) => (
            <span
              key={opt.id}
              className="inline-flex items-center gap-1 bg-primary/10 text-primary px-2.5 py-1 rounded-md text-xs font-medium"
            >
              {opt.name}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove ${opt.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeValue(opt.id);
                  }}
                  className="p-0.5 rounded hover:bg-primary/20"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </span>
          ))}

          <input
            id={inputId}
            value={search}
            onChange={handleInputChange}
            onFocus={() => !disabled && setOpen(true)}
            placeholder={value.length === 0 ? placeholder : ""}
            disabled={disabled}
            className="flex-1 outline-none bg-transparent text-base md:text-sm text-foreground min-w-[120px]"
          />

          <ChevronDown size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
        </div>

        {open && !disabled && filteredOptions.length > 0 && (
          <div className="mt-1 max-h-48 overflow-auto rounded-lg border border-border bg-card shadow-md z-30">
            {filteredOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => addValue(opt.id)}
                className="w-full text-left px-3 py-2.5 sm:py-2 text-sm text-foreground cursor-pointer hover:bg-accent transition-colors"
              >
                {opt.name}
              </button>
            ))}
          </div>
        )}

        {error && <p className="text-xs text-red-600 mt-1.5">{error}</p>}
      </div>
    );
  }
);

MultiSelectSearch.displayName = "MultiSelectSearch";
