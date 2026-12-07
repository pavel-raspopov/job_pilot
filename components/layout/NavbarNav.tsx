"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

type NavItem = {
  label: string;
  href: string;
};

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Find Jobs", href: "/find-jobs" },
  { label: "Profile", href: "/profile" },
];

/** A section is active on its own page and every page under it (job details). */
function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavbarNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <>
      <nav aria-label="Main" className="hidden md:flex items-center gap-8">
        {NAV_ITEMS.map((item) => {
          const isActive = isActivePath(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`text-sm font-medium transition-colors ${
                isActive ? "text-accent" : "text-text-dark hover:text-accent"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Below md the links do not fit beside the logo and CTA, so they move
          into a menu: without it a phone had no way to reach Find Jobs or
          Profile from the header. */}
      <div className="md:hidden flex justify-center">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          className="p-2 rounded-md text-text-dark hover:bg-surface-secondary transition-colors focus:outline-none focus:ring-1 focus:ring-accent"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open ? (
        <nav
          id="mobile-nav"
          aria-label="Main"
          className="md:hidden absolute left-0 right-0 top-16 bg-surface border-b border-border shadow-card"
        >
          <ul className="flex flex-col py-2">
            {NAV_ITEMS.map((item) => {
              const isActive = isActivePath(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`block px-6 py-3 text-sm font-medium transition-colors ${
                      isActive
                        ? "text-accent"
                        : "text-text-dark hover:bg-surface-secondary"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
    </>
  );
}
