import { ShieldCheck, Unlock } from "lucide-react";

export const RoleChip = ({
  roleName,
  onClick,
  clickable,
}: {
  roleName: string;
  onClick?: () => void;
  clickable?: boolean;
}) => {
  const isAdmin = roleName === "ADMIN";
  const isInteractive = clickable ?? Boolean(onClick && isAdmin);

  const classes = `inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
    isAdmin
      ? "bg-red-600 text-white"
      : "bg-primary/10 text-primary"
  }`;

  const content = (
    <>
      {isAdmin ? (
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Unlock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{roleName}</span>
    </>
  );

  if (!isInteractive || !onClick) {
    return <span className={classes}>{content}</span>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`${classes} cursor-pointer ${
        isAdmin ? "hover:bg-red-700" : "hover:bg-primary/15"
      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
      title="Change member role"
    >
      {content}
    </button>
  );
};
