import type React from "react";

type IconComponent = React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

export const PageHeader = ({
  title,
  description,
  actionTitle,
  Icon,
  onAction,
  loading = false,
  disabled = false,
  second = false,
  onAction2,
  loading2 = false,
  disabled2 = false,
  actionTitle2 = "",
  Icon2,
}: {
  title: string;
  description?: string;
  actionTitle?: string;
  Icon?: IconComponent;
  onAction?: () => void;
  loading?: boolean;
  disabled?: boolean;
  second?: boolean;
  onAction2?: () => void;
  loading2?: boolean;
  disabled2?: boolean;
  actionTitle2?: string;
  Icon2?: IconComponent;
}) => {
  const showPrimary = Boolean(actionTitle?.trim()) && !disabled;
  const showSecondary = Boolean(second && actionTitle2?.trim() && !disabled2);

  return (
    <header className="mb-6 flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-balance text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground sm:text-base">{description}</p>
        )}
      </div>

      {(showPrimary || showSecondary) && (
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {showPrimary && (
            <button
              type="button"
              onClick={onAction}
              disabled={loading}
              aria-busy={loading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[40px]"
            >
              {loading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" aria-hidden="true" />
              ) : (
                Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{actionTitle}</span>
            </button>
          )}
          {showSecondary && (
            <button
              type="button"
              onClick={onAction2}
              disabled={loading2}
              aria-busy={loading2}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[40px]"
            >
              {loading2 ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
              ) : (
                Icon2 && <Icon2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{actionTitle2}</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
};
