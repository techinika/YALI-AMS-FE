import { ChangeEvent, useId } from "react";

interface InputFieldProps {
  label: string;
  name: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLTextAreaElement>) => void;
  placeholder: string;
  rows?: number;
}

export const TextAreaField: React.FC<InputFieldProps> = ({
  label,
  name,
  value,
  onChange,
  placeholder,
  rows = 5,
}) => {
  const generatedId = useId();
  const textareaId = name || generatedId;

  return (
    <div className="flex flex-col space-y-1.5">
      <label htmlFor={textareaId} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <textarea
        id={textareaId}
        name={name}
        value={value}
        onChange={onChange}
        rows={rows}
        placeholder={placeholder}
        className="p-3 text-base md:text-sm text-foreground border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary transition-colors bg-card"
      />
    </div>
  );
};
