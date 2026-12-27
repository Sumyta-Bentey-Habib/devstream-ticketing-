import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { SearchBar } from "@/components/common/SearchBar";
import { HOME_TEXT } from "@/constants/text";
import { ROUTES } from "@/constants/routes";
import type { EventSearchFilters } from "@/hooks/useEventSearch";
import styles from "./HeroSection.module.css";

interface HeroSectionProps {
  filters: EventSearchFilters;
  onChange: <K extends keyof EventSearchFilters>(key: K, value: EventSearchFilters[K]) => void;
  onSubmit: () => void;
}

export function HeroSection({ filters, onChange, onSubmit }: HeroSectionProps) {
  return (
    <section className={styles.hero}>
      <div className={styles.inner}>
        <div className={styles.content}>
          <p className={styles.eyebrow}>{HOME_TEXT.heroEyebrow}</p>
          <h1 className={styles.title}>{HOME_TEXT.heroTitle}</h1>
          <p className={styles.subtitle}>{HOME_TEXT.heroSubtitle}</p>
          <div className={styles.actions}>
            <a href="#events"><Button size="lg">{HOME_TEXT.heroPrimaryCta}</Button></a>
            <Link href={ROUTES.bookings}><Button variant="secondary" size="lg">{HOME_TEXT.heroSecondaryCta}</Button></Link>
          </div>
          <div className={styles.stats}>
            <div className={styles.stat}><span className={styles.statValue}>500+</span><span className={styles.statLabel}>Events</span></div>
            <div className={styles.stat}><span className={styles.statValue}>50k+</span><span className={styles.statLabel}>Tickets booked</span></div>
            <div className={styles.stat}><span className={styles.statValue}>99%</span><span className={styles.statLabel}>Happy attendees</span></div>
          </div>
        </div>
        <div className={styles.panel}>
          <div className={styles.panelCard}>
            <p className={styles.panelLabel}>Why DevStream</p>
            <ul className={styles.panelList}>
              <li className={styles.panelItem}><span className={styles.panelDot} />Clear seat selection in real time</li>
              <li className={styles.panelItem}><span className={styles.panelDot} />Transparent pricing with no surprises</li>
              <li className={styles.panelItem}><span className={styles.panelDot} />Manage bookings from one place</li>
            </ul>
          </div>
        </div>
      </div>
      <div className={styles.searchWrap}>
        <SearchBar filters={filters} onChange={onChange} onSubmit={onSubmit} />
      </div>
    </section>
  );
}
