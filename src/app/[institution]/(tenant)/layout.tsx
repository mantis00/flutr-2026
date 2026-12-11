import { auth } from "@/auth";
import { canCrossTenant, requireUser } from "@/lib/authz";
import { ROUTES } from "@/lib/routes";
import { redirect } from "next/navigation";
import TenantHeader from "@/components/platform/layout/tenant/tenant-header";
import TenantSidebar from "@/components/platform/layout/tenant/tenant-sidebar";
import TenantFooter from "@/components/platform/layout/tenant/tenant-footer";

export default async function TenantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ institution: string }>;
}) {
  const { institution: slug } = await params;
  const session = await auth();

  const user = (() => {
    try {
      return requireUser(session);
    } catch {
      redirect(ROUTES.login);
    }
  })();

  // Authoritative tenant check: middleware compares a claim it cannot revalidate, so it
  // defers to here once the claim is stale. `auth()` has just re-read the row, so a user
  // whose institution was renamed lands on the current slug instead of /unauthorized.
  const ownSlug = session?.user?.institutionSlug;

  if (ownSlug !== slug && !canCrossTenant(user)) {
    redirect(ownSlug ? ROUTES.tenant.dashboard(ownSlug) : ROUTES.unauthorized);
  }

  return (
    <div className="bg-background fixed inset-0 flex flex-col overflow-hidden">
      <TenantHeader user={user} sessionUser={session?.user} />

      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <TenantSidebar />
        <main id="main-content" className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>

      <TenantFooter />
    </div>
  );
}
