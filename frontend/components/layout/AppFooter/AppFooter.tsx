import Link from "next/link";
import { APP_TEXT, NAV_TEXT } from "@/constants/text";
import { ROUTES } from "@/constants/routes";
import styles from "./AppFooter.module.css";

export function AppFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.brand}>
          <p className={styles.name}>{APP_TEXT.appName}</p>
          <p className={styles.tagline}>{APP_TEXT.brandTagline}</p>
        </div>
        <div className={styles.links}>
          <Link href={ROUTES.home} className={styles.link}>{NAV_TEXT.home}</Link>
          <Link href={ROUTES.bookings} className={styles.link}>{NAV_TEXT.bookings}</Link>
          <Link href={ROUTES.dashboard} className={styles.link}>{NAV_TEXT.dashboard}</Link>
        </div>
        <p className={styles.copy}>© 2026 {APP_TEXT.appName}. All rights reserved.</p>
      </div>
    </footer>
  );
}
