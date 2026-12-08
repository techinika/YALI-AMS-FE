import { useId } from "react";

interface FilterOption {
  id?: string | number;
  name?: string;
}

export const FilterDropdown = ({
  title,
  options,
  onChange,
  value,
}: {
  title: string;
  options: Array<FilterOption | string>;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  value: string;
}) => {
  const selectId = useId();

  return (
    <div className="flex flex-col flex-1 min-w-0">
      <label htmlFor={selectId} className="text-xs font-medium text-muted-foreground mb-1">
        {title}
      </label>
      <select
        id={selectId}
        className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm text-foreground border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary bg-card"
        onChange={onChange}
        value={value}
      >
        <option value="">All {title}</option>
        {options.map((option) => {
          const isString = typeof option === "string";
          const key = isString ? option : option?.id ?? option?.name ?? "";
          const optionValue = isString ? option : option?.name ?? "";
          const label = isString
            ? option.charAt(0).toUpperCase() + option.slice(1)
            : option?.name ?? "";
          return (
            <option key={key} value={optionValue}>
              {label}
            </option>
          );
        })}
      </select>
    </div>
  );
};
