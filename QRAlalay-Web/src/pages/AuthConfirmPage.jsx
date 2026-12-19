import { useEffect, useState } from 'react';
import { useI18n } from '../i18n.jsx';
import PageLayout from '../components/PageLayout.jsx';
import Notice from '../components/Notice.jsx';
import { parseAuthConfirmationSearch, verifyAuthConfirmation } from '../services/authConfirmation.js';
import { ANDROID_APK_DOWNLOAD_URL } from '../services/appDownload.js';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || import.meta.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';

export default function AuthConfirmPage() {
  const { t } = useI18n();
  const [credential] = useState(() => parseAuthConfirmationSearch(window.location.search));
  const [tokenHash, setTokenHash] = useState(credential.tokenHash);
  const [status, setStatus] = useState(credential.valid ? 'ready' : 'invalid');
  const [activation, setActivation] = useState(null);

  useEffect(() => {
    // Remove the one-use token from browser history before rendering any
    // interactive page content. No confirmation request is made by page load.
    window.history.replaceState(null, '', '/auth/confirm');
  }, []);

  async function confirmEmail() {
    if (!['ready', 'network', 'rate_limited'].includes(status) || !tokenHash) return;
    setStatus('working');
    const result = await verifyAuthConfirmation({
      supabaseUrl: SUPABASE_URL,
      anonKey: SUPABASE_KEY,
      tokenHash,
      type: credential.type,
    });
    if (!['network', 'rate_limited'].includes(result.reason)) setTokenHash(null);
    setActivation(result.activation || null);
    setStatus(result.ok ? 'confirmed' : result.reason === 'network' ? 'network' : result.reason === 'rate_limited' ? 'rate_limited' : 'invalid');
  }

  return (
    <PageLayout>
      <a className="back-link" href="/">{t('backHome')}</a>
      <section className="card auth-confirm-card" aria-labelledby="auth-confirm-title">
        <h1 id="auth-confirm-title" className="page-title">{t('authConfirmTitle')}</h1>
        {status === 'ready' && <>
          <p>{t('authConfirmExplain')}</p>
          <Notice tone="info"><p>{t('authConfirmRelationshipNote')}</p></Notice>
          <button className="button button--primary button--large" type="button" onClick={confirmEmail}>
            {t('authConfirmAction')}
          </button>
        </>}
        {status === 'working' && <p role="status" aria-live="polite">{t('authConfirmWorking')}</p>}
        {status === 'confirmed' && <Notice tone="success" role="status">
          <p className="notice__title">{t('authConfirmSuccessTitle')}</p>
          <p>{activation === 'activated' ? t('authConfirmActivatedBody')
            : activation === 'not_eligible' ? t('authConfirmManualActivationBody')
              : t('authConfirmActivationCheckBody')}</p>
          <a className="button button--primary button--large" href={ANDROID_APK_DOWNLOAD_URL}
            target="_blank" rel="noopener noreferrer">{t('authConfirmDownloadApp')}</a>
          <p className="helper-text">{t('authConfirmDownloadTip')}</p>
        </Notice>}
        {(status === 'network' || status === 'rate_limited') && <Notice tone="danger" role="alert">
          <p>{status === 'rate_limited' ? t('authConfirmRateLimited') : t('authConfirmNetwork')}</p>
          <button className="button button--secondary" type="button" onClick={confirmEmail}>{t('tryAgain')}</button>
        </Notice>}
        {status === 'invalid' && <Notice tone="warning" role="status">
          <p>{t('authConfirmInvalid')}</p>
        </Notice>}
      </section>
    </PageLayout>
  );
}
