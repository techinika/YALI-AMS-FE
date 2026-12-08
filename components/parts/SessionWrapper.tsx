"use client";

import React from "react";
import { Briefcase, User2 } from "lucide-react";

interface SectionWrapperProps {
  id: number;
  title: string;
  mandatory: boolean;
  children: React.ReactNode;
}

const SectionWrapper: React.FC<SectionWrapperProps> = ({
  id,
  title,
  mandatory,
  children,
}) => {
  const headerIcon =
    id === 1 ? (
      <User2 className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
    ) : (
      <Briefcase className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
    );

  return (
    <section className="bg-card p-5 sm:p-6 rounded-xl border border-border">
      <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold text-foreground mb-5 border-b border-border pb-3">
        {headerIcon}
        <span>
          {id}. {title}
          {mandatory && <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>}
        </span>
      </h2>
      {children}
    </section>
  );
};

export default SectionWrapper;
