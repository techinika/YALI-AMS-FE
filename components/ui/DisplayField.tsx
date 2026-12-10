"use client";

import React from "react";
import { ExternalLink } from "lucide-react";
import { normalizeExternalHref } from "@/lib/utils/url";

function DisplayField({
  text,
  asLink = false,
}: {
  text: string | undefined;
  asLink?: boolean;
}) {
  const href = asLink ? normalizeExternalHref(text) : null;

  return (
    <div className="bg-muted/60 border border-border/60 px-3.5 py-2.5 rounded-lg text-sm text-foreground">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 break-all font-medium text-primary hover:underline"
        >
          <span>{text}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </a>
      ) : (
        <p className="break-words">{text || "---"}</p>
      )}
    </div>
  );
}

export default DisplayField;
