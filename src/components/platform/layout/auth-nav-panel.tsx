"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useParams, usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Shield, X, LayoutDashboard, Building2, Package, Leaf, Warehouse } from "lucide-react";

import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/lib/routes";
import { BackButton } from "@/components/shared/back-button";
import { useInstitutionData } from "@/components/providers/institution-provider";

interface PanelLink {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PLATFORM_LINKS: PanelLink[] = [
  { label: "Platform Dashboard", href: ROUTES.admin.dashboard, icon: LayoutDashboard },
  { label: "Institutions", href: ROUTES.admin.institutions, icon: Building2 },
  { label: "Butterflies", href: ROUTES.admin.species, icon: Leaf },
  { label: "Suppliers", href: ROUTES.admin.suppliers, icon: Warehouse },
];

function getTenantLinks(slug: string): PanelLink[] {
  return [
    { label: "Dashboard", href: ROUTES.tenant.dashboard(slug), icon: LayoutDashboard },
    { label: "Organization", href: ROUTES.tenant.organization(slug), icon: Building2 },
    { label: "Shipments", href: ROUTES.tenant.shipments(slug), icon: Package },
  ];
}

function PanelSection({
  title,
  links,
  pathname,
}: {
  title: string;
  links: PanelLink[];
  pathname: string;
}) {
  return (
    <div>
      <p
        className="text-muted-foreground mb-1 truncate px-2 text-[10px] font-semibold tracking-wider uppercase"
        title={title}
      >
        {title}
      </p>
      <ul className="space-y-0.5">
        {links.map((link) => {
          const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
          const Icon = link.icon;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                  "focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
                aria-current={active ? "page" : undefined}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AuthNavPanel() {
  // Closed by default: when open, the fixed panel covers page content and focused controls
  // (WCAG 2.4.11). The "Open admin navigation" button stays in the same corner.
  const [open, setOpen] = useState(false);
  const { data: session } = useSession();
  const pathname = usePathname();
  const institution = useInstitutionData();
  const params = useParams<{ institution?: string }>();

  // One toggle that stays mounted (disclosure pattern): it is never the element that disappears,
  // and it comes before the panel, so the next Tab after opening reaches the panel's links.
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const close = useCallback(() => {
    // The panel's content unmounts on close, so focus inside it would fall to <body>: hand it to
    // the toggle. Focus anywhere else (Escape is caught document-wide) is left where it is.
    if (panelRef.current?.contains(document.activeElement)) toggleRef.current?.focus();
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        close();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, close]);

  if (!session?.user?.role) return null;

  const role = session.user.role.toUpperCase();
  const isSuperuser = role === "SUPERUSER";

  // Slug from URL param (present on [institution] routes), then session fallback for non-superusers.
  const tenantSlug =
    params?.institution ?? (isSuperuser ? null : session.user.institutionSlug) ?? null;

  return (
    <nav aria-label="Admin quick navigation" className="fixed top-16 right-4 z-50">
      <Button
        ref={toggleRef}
        variant={open ? "ghost" : "outline"}
        size="icon"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={open ? "Close admin navigation" : "Open admin navigation"}
        aria-expanded={open}
        // Only while the panel is mounted, so the reference never dangles.
        aria-controls={open ? panelId : undefined}
        // Open, it sits where the panel header's close button was (panel border + header padding).
        className={open ? "absolute top-[9px] right-[13px] size-6" : "bg-background shadow-lg"}
      >
        {open ? (
          <X className="size-3.5" aria-hidden="true" />
        ) : (
          <Shield className="size-4" aria-hidden="true" />
        )}
      </Button>
      {open && (
        <div id={panelId} ref={panelRef} className="bg-background w-56 rounded-lg border shadow-lg">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <p className="text-sm font-semibold">{isSuperuser ? "Admin Panel" : "Quick Nav"}</p>
            {/* Keeps the header's size; the toggle is drawn over it. */}
            <span className="size-6 shrink-0" aria-hidden="true" />
          </div>

          <div className="space-y-3 p-3">
            {isSuperuser && (
              <PanelSection title="Platform" links={PLATFORM_LINKS} pathname={pathname} />
            )}

            {tenantSlug && (
              <PanelSection
                title={institution?.name ?? tenantSlug}
                links={getTenantLinks(tenantSlug)}
                pathname={pathname}
              />
            )}

            <div className="border-t pt-2">
              <BackButton
                fallbackHref={
                  tenantSlug
                    ? ROUTES.tenant.dashboard(tenantSlug)
                    : isSuperuser
                      ? ROUTES.admin.dashboard
                      : "/"
                }
              />
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
