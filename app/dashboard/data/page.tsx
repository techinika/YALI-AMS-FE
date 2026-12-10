import { Suspense } from "react";
import DataPage from "@/components/DashboardPages/DataPage";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <DataPage />
    </Suspense>
  );
}
