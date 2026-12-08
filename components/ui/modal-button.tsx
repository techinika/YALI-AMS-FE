export const ModalButton: React.FC<{
  children: React.ReactNode;
  onClick: () => void;
  variant: "confirm" | "cancel";
  disabled?: boolean;
}> = ({ children, onClick, variant, disabled = false }) => {
  const baseStyle =
    "inline-flex items-center justify-center min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 cursor-pointer disabled:cursor-not-allowed";

  if (variant === "confirm") {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`${baseStyle} bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500 disabled:bg-red-300`}
      >
        {children}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${baseStyle} border border-border bg-card text-foreground hover:bg-accent focus-visible:ring-ring disabled:opacity-60`}
    >
      {children}
    </button>
  );
};
