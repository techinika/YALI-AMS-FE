import React, { useId } from "react";

interface PhoneInputProps {
  id?: string;
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  error?: boolean;
  helperText?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}

export const PhoneInputTailwind = ({
  id,
  label,
  value,
  onChange,
  error,
  helperText,
  placeholder,
  required = false,
  disabled = false,
}: PhoneInputProps) => {
  const generatedId = useId();
  const inputId = id || generatedId;
  const helperId = helperText ? `${inputId}-helper` : undefined;

  return (
    <div className="flex flex-col w-full">
      <label htmlFor={inputId} className="text-sm font-medium text-foreground mb-1.5">
        {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
      </label>
      <div className="relative">
        <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
          <span className="text-muted-foreground text-sm font-medium">+</span>
        </div>
        <input
          id={inputId}
          type="tel"
          inputMode="tel"
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={error || undefined}
          aria-describedby={helperId}
          className={`w-full min-h-[44px] sm:min-h-[40px] py-2 pr-3 pl-7 text-base md:text-sm text-foreground bg-card border ${
            error ? "border-red-500 focus:ring-red-500/30" : "border-input focus:ring-ring/30 focus:border-primary"
          } rounded-lg focus:outline-none focus:ring-2 transition-colors disabled:bg-muted disabled:cursor-not-allowed`}
        />
      </div>
      {helperText && (
        <p id={helperId} className={`text-xs mt-1.5 ${error ? "text-red-600" : "text-muted-foreground"}`}>
          {helperText}
        </p>
      )}
    </div>
  );
};
