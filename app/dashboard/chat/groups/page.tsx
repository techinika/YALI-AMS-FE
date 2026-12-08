import { Suspense } from "react";
import { GroupChatsPage } from "@/components/DashboardPages/GroupChatsPage";

function page() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      }
    >
      <GroupChatsPage />
    </Suspense>
  );
}

export default page;
