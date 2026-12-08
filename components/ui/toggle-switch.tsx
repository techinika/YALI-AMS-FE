import { useId } from "react";

export const ToggleSwitch = ({
  labelText,
  checked,
  onChange,
  disabled = false,
}: {
  labelText: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) => {
  const id = useId();
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3 py-2 border-b border-border last:border-b-0">
      <label htmlFor={id} className={`text-sm font-medium text-foreground ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
        {labelText}
      </label>
      <label htmlFor={id} className={`relative inline-flex items-center shrink-0 ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-checked={checked}
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          className="sr-only peer"
        />
        <div className={`w-11 h-6 bg-muted border border-border peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-card after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary peer-checked:border-primary ${disabled ? "opacity-50" : ""}`} />
      </label>
    </div>
  );
};
