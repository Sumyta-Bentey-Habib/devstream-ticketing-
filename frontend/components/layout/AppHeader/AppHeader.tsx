"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ROUTES } from "@/constants/routes";
import { APP_TEXT, NAV_TEXT } from "@/constants/text";
import { classNames } from "@/utils/classNames";
import { Button } from "@/components/ui/Button";
import styles from "./AppHeader.module.css";

const NAV_ITEMS = [
  { href: ROUTES.home, label: NAV_TEXT.home },
  { href: ROUTES.bookings, label: NAV_TEXT.bookings },
  { href: ROUTES.dashboard, label: NAV_TEXT.dashboard },
];

export function AppHeader() {
  const pathname = usePathname();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const isActive = (href: string) => (href === ROUTES.home ? pathname === href : pathname.startsWith(href));

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href={ROUTES.home} className={styles.brand} aria-label={APP_TEXT.appName}>
          <span className={styles.brandMark} aria-hidden="true">D</span>
          <span className={styles.brandName}>{APP_TEXT.appName}</span>
        </Link>

        <button
          type="button"
          className={styles.menuButton}
          aria-expanded={isMenuOpen}
          aria-controls="main-nav"
          onClick={() => setIsMenuOpen((prev) => !prev)}
        >
          <span className={styles.menuBar} />
          <span className={styles.menuBar} />
          <span className={styles.menuBar} />
          <span className="srOnly">Toggle navigation</span>
        </button>

        <nav id="main-nav" className={classNames(styles.nav, isMenuOpen && styles.navOpen)} aria-label="Main navigation">
          <ul className={styles.navList}>
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={classNames(styles.navLink, isActive(item.href) && styles.navLinkActive)}
                  onClick={() => setIsMenuOpen(false)}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className={styles.actions}>
            <Link href={ROUTES.home} className={styles.signInLink}>{NAV_TEXT.signIn}</Link>
            <Link href={ROUTES.home}>
              <Button size="sm">{NAV_TEXT.getStarted}</Button>
            </Link>
          </div>
        </nav>
      </div>
    </header>
  );
}
