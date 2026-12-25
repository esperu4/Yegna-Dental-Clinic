/**
 * The bottom tab bar (PRD §8 Design: usable one-handed on a 5.5" screen): Today, the call list and
 * approvals with how many are waiting, Patients, and More (print sheets, sheet photos, settings).
 * Each tab keeps the accessible name of the shortcut it replaces ("Call list · 2").
 */
import { useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { useApprovals, useCallList } from '../lib/dayData.ts';
import { type Route, go, route } from '../lib/router.ts';
import { session } from '../lib/session.ts';
import { Icon as LineIcon } from './icons.tsx';

/** Line icons, 24 × 24, drawn with the app's stroke style. */
const ICONS = {
  today: 'M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4M8 14h3v3H8z',
  calls: 'M7 3.5h3l1.5 5-2 1.5a11 11 0 0 0 5 5l1.5-2 5 1.5v3a2 2 0 0 1-2 2A17 17 0 0 1 5 5.5a2 2 0 0 1 2-2Z',
  approvals: 'M12 3.5 19 6v5.5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6Zm-3.5 8.5 2.5 2.5 4.5-5',
  patients:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5m2.5 3.6c1.6.8 2.5 2.4 2.5 4.4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
} as const;

function Icon(props: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={props.d} />
    </svg>
  );
}

export function TabBar() {
  const isDoctor = session.current.value?.user.role === 'doctor';
  const calls = useCallList();
  const approvals = useApprovals(isDoctor);
  const waiting = approvals?.days.reduce((n, d) => n + d.bookings.length, 0) ?? 0;
  const [more, setMore] = useState(false);
  const here = route.value;

  const tab = (to: Route, icon: keyof typeof ICONS, label: string, name: string, count?: number) => (
    <button
      type="button"
      class="tab"
      aria-current={here === to ? 'page' : undefined}
      aria-label={name}
      onClick={() => go(to)}
    >
      <span class="tab-icon">
        <Icon d={ICONS[icon]} />
        {count ? <span class="badge">{count}</span> : null}
      </span>
      <span class="tab-label">{label}</span>
    </button>
  );

  return (
    <>
      <nav class="tabbar" aria-label={t('tabs.label')}>
        <span class="rail-mark" aria-hidden="true">
          <LineIcon name="tooth" size={34} />
        </span>
        {tab('home', 'today', t('home.title'), t('home.title'))}
        {tab('calls', 'calls', t('tabs.calls'), t('calls.nav', { n: calls?.length ?? 0 }), calls?.length)}
        {isDoctor
          ? tab('approvals', 'approvals', t('tabs.approvals'), t('approvals.nav', { n: waiting }), waiting)
          : null}
        {tab('patients', 'patients', t('patients.nav'), t('patients.nav'))}
        <button
          type="button"
          class="tab"
          aria-expanded={more}
          aria-label={t('tabs.more')}
          onClick={() => setMore(true)}
        >
          <span class="tab-icon">
            <Icon d={ICONS.more} />
          </span>
          <span class="tab-label">{t('tabs.more')}</span>
        </button>
      </nav>
      {more ? (
        <div class="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && setMore(false)}>
          <section class="sheet more-sheet" aria-label={t('tabs.more')}>
            <span class="grabber" aria-hidden="true"></span>
            <div class="row-group">
              {(
                [
                  ['print', 'print.nav', 'print'],
                  ['imports', 'imports.nav', 'photo'],
                  ['settings', 'nav.settings', 'settings'],
                ] as const
              ).map(([to, label, icon]) => (
                <button
                  type="button"
                  class="row"
                  onClick={() => {
                    setMore(false);
                    go(to);
                  }}
                >
                  <span class="row-label">
                    <LineIcon name={icon} />
                    {t(label)}
                  </span>
                  <span aria-hidden="true">
                    <LineIcon name="forward" size={18} />
                  </span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setMore(false)}>
              {t('common.close')}
            </button>
          </section>
        </div>
      ) : null}
    </>
  );
}
