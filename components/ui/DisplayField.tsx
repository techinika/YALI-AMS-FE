"use client";

import React from "react";

function DisplayField({ text }: { text: string | undefined }) {
  return (
    <div className="bg-muted/60 border border-border/60 px-3.5 py-2.5 rounded-lg text-sm text-foreground">
      <p className="break-words">{text || "---"}</p>
    </div>
  );
}

export default DisplayField;
