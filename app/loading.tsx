"use client";

import React from "react";
import { PageSkeleton } from "@/components/ui/skeleton";

export {
  Skeleton,
  TableRowSkeleton,
  CardSkeleton,
  NotificationSkeleton,
  StatsCardSkeleton,
  ListSkeleton,
  PageSkeleton,
} from "@/components/ui/skeleton";

function Loading() {
  return <PageSkeleton />;
}

export default Loading;