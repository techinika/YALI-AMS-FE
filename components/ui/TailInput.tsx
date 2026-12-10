import React, { useId } from "react";

interface TailwindInputProps {
  id?: string;
  label: string;
  type?: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  placeholder?: string;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
  list?: string;
}

export const TailwindInput = React.memo(
  ({
    id,
    label,
    type = "text",
    value,
    onChange,
    onBlur,
    placeholder,
    required = false,
    error,
    helperText,
    multiline = false,
    rows = 3,
    disabled = false,
    list,
  }: TailwindInputProps) => {
    const generatedId = useId();
    const inputId = id || generatedId;
    const helperId = helperText ? `${inputId}-helper` : undefined;

    const baseClasses = `w-full px-3 py-2 text-base md:text-sm text-foreground bg-card border ${
      error ? "border-red-500 focus:ring-red-500/30" : "border-input focus:ring-ring/30 focus:border-primary"
    } rounded-lg focus:outline-none focus:ring-2 transition-colors disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed`;

    return (
      <div className="flex flex-col w-full">
        <label htmlFor={inputId} className="text-sm font-medium text-foreground mb-1.5">
          {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
        </label>
        {multiline ? (
          <textarea
            id={inputId}
            rows={rows}
            value={value}
            onChange={onChange}
            onBlur={onBlur}
            placeholder={placeholder}
            required={required}
            disabled={disabled}
            aria-invalid={error || undefined}
            aria-describedby={helperId}
            className={`${baseClasses} min-h-[88px]`}
          />
        ) : (
          <input
            id={inputId}
            type={type}
            value={value}
            onChange={onChange}
            onBlur={onBlur}
            placeholder={placeholder}
            disabled={disabled}
            required={required}
            list={list}
            aria-invalid={error || undefined}
            aria-describedby={helperId}
            className={`${baseClasses} min-h-[44px] sm:min-h-[40px]`}
          />
        )}
        {helperText && (
          <p
            id={helperId}
            className={`text-xs mt-1.5 ${error ? "text-red-600" : "text-muted-foreground"}`}
          >
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

TailwindInput.displayName = "TailwindInput";
