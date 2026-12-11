import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { canCrossTenant, requireUser } from "@/lib/authz";
import InstitutionsClient from "@/components/platform/institutions/institutions-client";
import { getPlatformInstitutions } from "@/lib/services/platform-institutions";

export default async function PlatformInstitutionsPage() {
  // The parent layout's platform gate cannot hold this page back — a page streams even
  // when its layout redirects — so the role is enforced here, before any read, and the
  // read goes through the gated service rather than the query.
  const session = await auth();
  const user = (() => {
    try {
      return requireUser(session);
    } catch {
      redirect("/login");
    }
  })();

  if (!canCrossTenant(user)) {
    redirect("/");
  }

  const raw = await getPlatformInstitutions();

  const institutions = raw.map((i) => {
    // Derived from the `stats_active` flag, which controls public-site visibility only.
    // It does not restrict staff access to the institution's admin area.
    const status = i.stats_active ? ("LIVE" as const) : ("HIDDEN" as const);

    return {
      id: i.id,
      name: i.name,
      slug: i.slug,
      city: i.city,
      state_province: i.state_province,
      country: i.country,
      email_address: i.email_address,
      logo_url: i.logo_url,
      created_at: i.created_at.toISOString(),
      status,
    };
  });
  return <InstitutionsClient institutions={institutions} />;
}
