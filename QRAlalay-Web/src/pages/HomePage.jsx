import { useEffect, useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { api } from '../services/api.js';
import PageLayout from '../components/PageLayout.jsx';
import CallActions from '../components/CallActions.jsx';
import CommunityIllustration from '../components/CommunityIllustration.jsx';

// Small illustrations for the three steps. Decorative: each step's meaning is
// in its title and line of text.
const STEP_ART = {
  scan: (
    <>
      <rect x="12" y="4" width="24" height="40" rx="5" fill="#FFFFFF" stroke="#103B66" strokeWidth="2.5" />
      <rect x="17" y="13" width="14" height="14" rx="2" fill="none" stroke="#F45C59" strokeWidth="2.5" />
      <path d="M20 16h3v3h-3zM25 21h3v3h-3z" fill="#103B66" />
      <path d="M15 32h18" stroke="#F45C59" strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
  request: (
    <>
      <path d="M8 10h32a3 3 0 013 3v18a3 3 0 01-3 3H22l-9 7v-7H8a3 3 0 01-3-3V13a3 3 0 013-3z" fill="#FFFFFF" stroke="#103B66" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M24 29s-7-4.2-7-8.6c0-2.3 1.8-3.9 3.7-3.9 1.5 0 2.6.8 3.3 2 .7-1.2 1.8-2 3.3-2 1.9 0 3.7 1.6 3.7 3.9 0 4.4-7 8.6-7 8.6z" fill="#FFBE28" />
    </>
  ),
  help: (
    <>
      <circle cx="17" cy="14" r="6" fill="#FFFFFF" stroke="#103B66" strokeWidth="2.5" />
      <circle cx="32" cy="16" r="5" fill="#FFFFFF" stroke="#103B66" strokeWidth="2.5" />
      <path d="M6 40c1-8 5.5-12 11-12s10 4 11 12M26 38c.8-6 3.5-9 7-9s6.5 3 7.5 9" fill="none" stroke="#103B66" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M20 30l4 4 8-9" fill="none" stroke="#5BA83A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};

// The public landing page: what QRAlalay is, three steps, and how to call.
// No accounts, statistics or claims beyond what the system does.
export default function HomePage() {
  const { t } = useI18n();
  const [barangayContacts, setBarangayContacts] = useState(undefined);
  const [contactLoadFailed, setContactLoadFailed] = useState(false);
  useEffect(() => {
    let active = true;
    api.getPublicBarangayContacts()
      .then((contacts) => {
        if (!active) return;
        setBarangayContacts(contacts);
        setContactLoadFailed(false);
      })
      .catch(() => {
        if (!active) return;
        setBarangayContacts([]);
        setContactLoadFailed(true);
      });
    return () => { active = false; };
  }, []);
  const steps = [
    { art: 'scan', tone: 'red', title: t('step1Title'), body: t('step1Body') },
    { art: 'request', tone: 'yellow', title: t('step2Title'), body: t('step2Body') },
    { art: 'help', tone: 'green', title: t('step3Title'), body: t('step3Body') },
  ];

  const hero = (
    <div className="hero">
      <div className="hero__text">
        <h1 className="hero__message">{t('brandMessage')}</h1>
        <p className="hero__tagline">{t('tagline')}</p>
      </div>
      <CommunityIllustration className="hero__art" />
    </div>
  );

  return (
    <PageLayout hero={hero}>
      <p className="lead">{t('homeIntro')}</p>

      <section aria-labelledby="how-heading" className="how">
        <h2 id="how-heading" className="section-title">{t('howTitle')}</h2>
        <ol className="step-tiles">
          {steps.map((step, index) => (
            <li className={`step-tile step-tile--${step.tone}`} key={step.art}>
              <span className="step-tile__art" aria-hidden="true">
                <svg width="38" height="38" viewBox="0 0 48 48">{STEP_ART[step.art]}</svg>
              </span>
              <span className="step-tile__number" aria-hidden="true">{index + 1}</span>
              <h3 className="step-tile__title">{step.title}</h3>
              <p className="step-tile__body">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <CallActions contacts={barangayContacts} barangayInfo={barangayContacts?.[0]} contactLoadFailed={contactLoadFailed} />
    </PageLayout>
  );
}
