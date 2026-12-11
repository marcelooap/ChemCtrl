import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { RefreshCw, X } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { useUpdate } from '../hooks/useUpdate';

const AUTO_DISMISS_MS = 60 * 1000;

/**
 * Aviso flutuante de atualização PWA (não-bloqueante).
 * Exibido no canto inferior direito por até 1 minuto, com opção de fechar (X)
 * sem recarregar a página nem apagar dados em preenchimento.
 * Renderizado via portal em document.body com pointer-events:auto apenas no card —
 * necessário porque Dialog/Sheet/AlertDialog do Radix aplicam pointer-events:none
 * no body enquanto abertos.
 */
export function UpdateModal() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { isAuthenticated, loading: authLoading } = useInternalAuth();
  const { updateAvailable, currentVersion, nextVersion, isUpdating, applyUpdate } =
    useUpdate();
  const [dismissed, setDismissed] = useState(false);

  const isPublicRoute =
    pathname.startsWith('/consulta/') ||
    pathname.startsWith('/consulta-produto/') ||
    pathname.startsWith('/consulta-equipamento/') ||
    pathname.startsWith('/login');

  const isVisible =
    !isPublicRoute &&
    !authLoading &&
    isAuthenticated &&
    updateAvailable &&
    !dismissed &&
    typeof document !== 'undefined';

  useEffect(() => {
    if (!isVisible || isUpdating) return;

    const timer = window.setTimeout(() => {
      setDismissed(true);
    }, AUTO_DISMISS_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isVisible, isUpdating]);

  if (!isVisible) return null;

  return createPortal(
    <div
      className="fixed bottom-4 right-4 z-[99999] w-[calc(100vw-2rem)] max-w-sm"
      style={{ pointerEvents: 'auto' }}
      role="status"
      aria-live="polite"
      aria-labelledby="update-modal-title"
      data-chemctrl-update-modal="true"
    >
      <div className="bg-card border border-border rounded-xl shadow-xl p-4 flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 shrink-0 rounded-lg bg-blue-50 flex items-center justify-center">
            <RefreshCw
              className={`w-4 h-4 text-[#2575D1] ${isUpdating ? 'animate-spin' : ''}`}
            />
          </div>

          <div className="flex-1 min-w-0 pr-1">
            <h2
              id="update-modal-title"
              className="text-sm font-semibold text-foreground leading-snug"
            >
              {t('pwa.update.title')}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              {t('pwa.update.description')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            disabled={isUpdating}
            aria-label={t('common.close', 'Fechar')}
            className="shrink-0 rounded-md p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs flex items-center justify-between gap-2">
          <span className="text-muted-foreground truncate">
            {currentVersion} &rarr;{' '}
            <span className="font-semibold text-[#2575D1]">
              {nextVersion ?? '...'}
            </span>
          </span>

          <Button
            type="button"
            size="sm"
            onClick={() => {
              void applyUpdate();
            }}
            disabled={isUpdating}
            className="h-7 px-3 rounded-lg font-medium text-xs bg-[#2575D1] hover:bg-[#2575D1]/90 text-white shrink-0"
          >
            {isUpdating ? t('pwa.update.updating') : t('pwa.update.updateNow')}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
