import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@shared/components/ui/dialog';
import { useSignedUrl } from '@industrializacao/hooks/useSignedUrl';

const SWIPE_THRESHOLD_PX = 48;

/** Visualização ampliada das fotos do checklist, com navegação entre elas. */
export default function ChecklistPhotoPreview({
  urls = [],
  models = {},
  index,
  onClose,
  onChangeIndex,
}) {
  const { t } = useTranslation();
  const touchStartX = useRef(null);
  const total = urls.length;
  const safeIndex = total > 0 ? Math.min(Math.max(index, 0), total - 1) : -1;
  const currentUrl = safeIndex >= 0 ? urls[safeIndex] : null;
  const model = currentUrl ? models?.[currentUrl] : null;
  const { signedUrl, loading } = useSignedUrl(currentUrl);
  const open = safeIndex >= 0 && Boolean(currentUrl);

  const goTo = (nextIndex) => {
    if (total <= 1) return;
    onChangeIndex?.((nextIndex + total) % total);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'ArrowLeft' && total > 1) {
        event.preventDefault();
        onChangeIndex?.((safeIndex - 1 + total) % total);
      }
      if (event.key === 'ArrowRight' && total > 1) {
        event.preventDefault();
        onChangeIndex?.((safeIndex + 1) % total);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, safeIndex, total, onChangeIndex]);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose?.()}>
      <DialogContent
        aria-describedby={undefined}
        className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden border-0 bg-black p-0 text-white shadow-none sm:rounded-none [&>button.absolute]:hidden"
      >
        <DialogTitle className="sr-only">
          {t('painel.comercial.agendamentos.checklist.photoPreviewTitle')}
        </DialogTitle>

        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <p className="text-sm font-medium tabular-nums">
            {safeIndex + 1} / {total}
            {model
              ? ` · ${t(`painel.comercial.agendamentos.checklist.photoModels.${model}.label`, {
                  defaultValue: model,
                })}`
              : null}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            aria-label={t('painel.comercial.agendamentos.checklist.photoPreviewClose')}
            title={t('painel.comercial.agendamentos.checklist.photoPreviewClose')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-6"
          onTouchStart={(event) => {
            touchStartX.current = event.changedTouches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            if (touchStartX.current == null || total <= 1) return;
            const deltaX = (event.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(deltaX) < SWIPE_THRESHOLD_PX) return;
            goTo(deltaX < 0 ? safeIndex + 1 : safeIndex - 1);
          }}
        >
          {total > 1 ? (
            <button
              type="button"
              onClick={() => goTo(safeIndex - 1)}
              className="absolute left-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:left-6"
              aria-label={t('painel.comercial.agendamentos.checklist.photoPreviewPrev')}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          ) : null}

          {loading || !signedUrl ? (
            <div className="h-48 w-48 animate-pulse rounded-xl bg-white/10" />
          ) : (
            <img
              src={signedUrl}
              alt={t('painel.comercial.agendamentos.checklist.photoAlt')}
              className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
            />
          )}

          {total > 1 ? (
            <button
              type="button"
              onClick={() => goTo(safeIndex + 1)}
              className="absolute right-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:right-6"
              aria-label={t('painel.comercial.agendamentos.checklist.photoPreviewNext')}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
