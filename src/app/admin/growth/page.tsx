import { requireAdmin } from "@/lib/session";
import GrowthDashboard from "@/components/admin/GrowthDashboard";

export const dynamic = "force-dynamic";

export default async function AdminGrowthPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; days?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const site = sp.site === "fbbtube" ? "fbbtube" : "pisster";
  const days = sp.days === "28" ? 28 : 7;

  return <GrowthDashboard initialSite={site} initialDays={days} />;
}
