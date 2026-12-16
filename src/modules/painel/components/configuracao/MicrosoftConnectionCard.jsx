import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cloud } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import {
  disconnectMicrosoftAuth,
  fetchMicrosoftAuthStatus,
  startMicrosoftAuth,
} from '@painel/lib/microsoftAuthApi';

function readCallbackNotice() {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const result = params.get('microsoft');
  if (!result) return '';

  params.delete('microsoft');
  params.delete('reason');
  const next = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`;
  window.history.replaceState({}, '', next);

  return result === 'connected' ? 'connected' : 'error';
}

export default function MicrosoftConnectionCard() {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await fetchMicrosoftAuthStatus();
      setStatus(payload);
    } catch (err) {
      setStatus(null);
      setError(err?.code || 'microsoft_auth_failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setNotice(readCallbackNotice());
    loadStatus();
  }, [loadStatus]);

  const handleConnect = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = await startMicrosoftAuth();
      if (!payload?.authorizationUrl) {
        throw new Error('microsoft_auth_failed');
      }
      window.location.assign(payload.authorizationUrl);
    } catch (err) {
      setError(err?.code || 'microsoft_auth_failed');
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError('');
    try {
      await disconnectMicrosoftAuth();
      setNotice('');
      await loadStatus();
    } catch (err) {
      setError(err?.code || 'microsoft_auth_failed');
    } finally {
      setBusy(false);
    }
  };

  const connected = Boolean(status?.connected);
  const needsReauth = Boolean(status?.needsReauth);

  return (
    <section className="rounded-xl border border-border bg-card px-5 py-5 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2575D1]/10 text-[#2575D1]">
            <Cloud className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              {t('painel.configuracao.microsoft.title')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('painel.configuracao.microsoft.description')}
            </p>
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {loading
                ? t('painel.configuracao.microsoft.loading')
                : connected
                  ? t('painel.configuracao.microsoft.connected', { suffix: status?.accountSuffix || '----' })
                  : needsReauth
                    ? t('painel.configuracao.microsoft.needsReauth')
                    : t('painel.configuracao.microsoft.disconnected')}
            </p>
            {notice === 'connected' ? (
              <p className="text-xs text-emerald-700">{t('painel.configuracao.microsoft.callbackConnected')}</p>
            ) : null}
            {notice === 'error' ? (
              <p className="text-xs text-destructive">{t('painel.configuracao.microsoft.callbackError')}</p>
            ) : null}
            {error ? (
              <p className="text-xs text-destructive">{t('painel.configuracao.microsoft.requestError')}</p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 gap-2">
          <Button type="button" onClick={handleConnect} disabled={loading || busy}>
            {connected || needsReauth
              ? t('painel.configuracao.microsoft.reconnect')
              : t('painel.configuracao.microsoft.connect')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleDisconnect}
            disabled={loading || busy || (!connected && !needsReauth)}
          >
            {t('painel.configuracao.microsoft.disconnect')}
          </Button>
        </div>
      </div>
    </section>
  );
}
