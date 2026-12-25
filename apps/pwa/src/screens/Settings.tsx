/**
 * Settings (PRD §8 item 12). Everyone: language, calendar, sign out. The Doctor also: procedures,
 * clinic hours, the crew, phones, a new paper code, and the setup steps again.
 */
import { PatientBotConnect } from '../components/PatientBotConnect.tsx';
import {
  ChangeMyPin,
  FingerSetting,
  MessageTimes,
  NotificationsSetting,
  ReaderStatus,
} from '../components/SettingsExtras.tsx';
import { TelegramLink } from '../components/TelegramLink.tsx';
import { PreferencesPicker } from '../components/clinicConfig.tsx';
import { Icon, type IconName } from '../components/icons.tsx';
import { Screen } from '../components/ui.tsx';
import { useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { type Route, back, go } from '../lib/router.ts';
import { session } from '../lib/session.ts';
import { AskPin } from './DoorGate.tsx';
import { PaperCodeStep } from './Intro.tsx';

const DOCTOR_LINKS: readonly [Route, Parameters<typeof t>[0], IconName][] = [
  ['users', 'settings.users', 'people'],
  ['procedures', 'settings.procedures', 'tooth'],
  ['hours', 'settings.hours', 'clock'],
  ['holidays', 'settings.holidays', 'sun'],
  ['devices', 'settings.devices', 'device'],
  ['wizard', 'settings.wizard', 'steps'],
];

export function Settings() {
  const isDoctor = session.current.value?.user.role === 'doctor';
  /** Making a new paper code: first the PIN, then the code. */
  const [paper, setPaper] = useState<{ needed: boolean; pin?: string } | null>(null);
  if (paper?.pin)
    return (
      <div class="door-gate">
        <PaperCodeStep pin={paper.pin} kind="again" onDone={() => setPaper(null)} />
      </div>
    );
  if (paper)
    return (
      <div class="door-gate">
        <AskPin
          title={t('paper.setting')}
          sub={`${t(paper.needed ? 'paper.needed' : 'paper.replaces')} ${t('paper.pinFirst')}`}
          later={() => setPaper(null)}
          onRight={(pin) => setPaper({ ...paper, pin })}
        />
      </div>
    );

  function signOut() {
    // Without a paper code the Doctor could never come back on any phone.
    if (isDoctor && !session.paperCode.value) return setPaper({ needed: true });
    if (confirm(t('settings.signOut.confirm'))) void session.signOut();
  }
  return (
    <Screen title={t('settings.title')} back={back}>
      <section class="stack">
        {isDoctor ? (
          <>
            <h2>{t('settings.group.clinic')}</h2>
            <div class="row-group">
              {DOCTOR_LINKS.map(([to, label, icon]) => (
                <button type="button" class="row" onClick={() => go(to)}>
                  <span class="row-label">
                    <Icon name={icon} />
                    {t(label)}
                  </span>
                  <span aria-hidden="true">
                    <Icon name="forward" size={18} />
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : null}

        <h2>{t('settings.group.me')}</h2>
        <div class="card panel">
          <PreferencesPicker />
        </div>
        <div class="card panel">
          <NotificationsSetting />
        </div>
        <div class="card panel">
          <TelegramLink />
        </div>
        <FingerSetting />
        <ChangeMyPin />
        {isDoctor ? (
          <button type="button" class="row" onClick={() => setPaper({ needed: false })}>
            <span class="row-label">
              <Icon name="paper" />
              {t('paper.setting')}
            </span>
            <span aria-hidden="true">
              <Icon name="forward" size={18} />
            </span>
          </button>
        ) : null}

        {isDoctor ? (
          <>
            <h2>{t('settings.messageTimes')}</h2>
            <div class="card panel first-title">
              <MessageTimes />
            </div>
            <div class="card panel">
              <PatientBotConnect />
            </div>
            <div class="card panel">
              <ReaderStatus />
            </div>
          </>
        ) : null}

        <button type="button" class="danger" onClick={signOut}>
          {t('settings.signOut')}
        </button>
      </section>
    </Screen>
  );
}
