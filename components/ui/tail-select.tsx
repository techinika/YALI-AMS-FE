import React, { useId } from "react";

interface SelectOption {
  id?: string;
  name: string;
}

interface TailwindSelectProps {
  id?: string;
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  options: SelectOption[];
  placeholder?: string;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  disabled?: boolean;
}

export const TailwindSelect = React.memo(
  ({
    id,
    label,
    value,
    onChange,
    options,
    placeholder,
    required = false,
    error,
    helperText,
    disabled = false,
  }: TailwindSelectProps) => {
    const generatedId = useId();
    const selectId = id || generatedId;
    const helperId = helperText ? `${selectId}-helper` : undefined;

    return (
      <div className="flex flex-col w-full">
        <label htmlFor={selectId} className="text-sm font-medium text-foreground mb-1.5">
          {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
        </label>
        <select
          id={selectId}
          value={value}
          onChange={onChange}
          required={required}
          disabled={disabled}
          aria-invalid={error || undefined}
          aria-describedby={helperId}
          className={`w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base md:text-sm text-foreground border ${
            error ? "border-red-500 focus:ring-red-500/30" : "border-input focus:ring-ring/30 focus:border-primary"
          } bg-card rounded-lg focus:outline-none focus:ring-2 transition-colors ${
            disabled ? "bg-muted text-muted-foreground cursor-not-allowed" : ""
          }`}
        >
          <option value="" disabled>
            {placeholder || `Select ${label}`}
          </option>
          {options.map((option) => (
            <option
              key={option.id || option.name}
              value={option.id || option.name}
            >
              {option.name}
            </option>
          ))}
        </select>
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

TailwindSelect.displayName = "TailwindSelect";
