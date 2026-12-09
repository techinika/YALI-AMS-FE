import DashboardHome from "@/components/DashboardPages/DashboardHome";
import { OnlyAdmin } from "@/components/Other/AccessDashboard";

export default function DashboardPage() {
  return (
    <OnlyAdmin>
      <DashboardHome />
    </OnlyAdmin>
  );
}