import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, CheckCircle2, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import SignedImage from '@industrializacao/components/SignedImage';
import { CHECKLIST_KIND, VASILHAME_PHOTO_TYPES } from '@painel/lib/carregamentoChecklistConfig';
import { cn } from '@shared/lib/utils';

const prefix = 'painel.comercial.agendamentos.checklist';

function PhotoButton({ model, gallery = false, uploadAction, saving, onUpload }) {
  const { t } = useTranslation();
  const input = useRef(null);
  const action = gallery ? 'attachPhotos' : 'takePhoto';
  const cardCamera = model && !gallery;
  const busy = model ? cardCamera && uploadAction === model : uploadAction === action;
  const Icon = busy ? Loader2 : gallery ? ImagePlus : Camera;
  const label = model ? t(`${prefix}.photoModels.${model}.label`) : t(`${prefix}.${action}`);
  const title = model ? `${t(`${prefix}.${action}`)}: ${label}` : label;
  const hint = cardCamera ? t(`${prefix}.photoModels.${model}.hint`) : '';

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture={gallery ? undefined : 'environment'}
        multiple={gallery}
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = '';
          if (files.length) onUpload(files, model || action);
        }}
      />
      <button
        type="button"
        disabled={Boolean(uploadAction) || saving}
        aria-busy={busy}
        aria-label={hint ? `${title}. ${hint}` : title}
        title={title}
        onClick={() => input.current?.click()}
        className={cn(
          'flex flex-col justify-center gap-1 rounded-lg text-xs transition-colors focus-visible:ring-2 focus-visible:ring-[#2575D1] disabled:opacity-60',
          !model && 'min-h-14 min-w-[7rem] items-center border border-dashed border-gray-300 px-3 py-2 text-muted-foreground hover:border-[#2575D1] hover:text-[#2575D1]',
          cardCamera && 'w-full flex-1 items-start justify-start px-2 py-2 text-left hover:bg-[#2575D1]/5 sm:px-3',
          model && gallery && 'absolute right-0 top-0 h-10 w-10 items-center text-muted-foreground hover:bg-[#2575D1]/10 hover:text-[#2575D1]'
        )}
      >
        <span className={cn('flex items-center gap-1.5 font-medium', !model && 'flex-col', cardCamera && 'min-h-6 w-full pr-8')}>
          <Icon
            aria-hidden="true"
            className={cn('h-4 w-4 shrink-0', busy && 'animate-spin', cardCamera && 'text-[#2575D1]')}
          />
          {model && gallery ? null : label}
        </span>
        {hint ? <span className="text-muted-foreground">{hint}</span> : null}
      </button>
    </>
  );
}

function PhotoThumbnail({ photo, label, readOnly, disabled, onPreview, onRemove }) {
  const { t } = useTranslation();
  const { url, index } = photo;
  const description = `${label} (${index + 1})`;

  return (
    <div className="relative w-20 max-w-full">
      <button
        type="button"
        onClick={() => onPreview(index)}
        className="block w-full rounded-lg hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#2575D1]"
        aria-label={`${t(`${prefix}.photoPreviewTitle`)}: ${description}`}
      >
        <SignedImage url={url} alt={description} className="h-16 w-full rounded-lg border object-cover" />
      </button>
      {!readOnly ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onRemove(url)}
          className="absolute right-0 top-0 rounded-full border bg-card p-1.5 text-red-600 shadow-sm focus-visible:ring-2 focus-visible:ring-[#2575D1]"
          aria-label={`${t('buttons.delete')}: ${description}`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

export default function ChecklistFotos({ item, readOnly, saving, uploadAction, onUpload, onPreview, onRemove }) {
  const { t } = useTranslation();
  const photos = (item.fotos || []).map((url, index) => ({ url, index }));
  const buttonProps = { saving, uploadAction, onUpload };
  const thumbnailProps = { readOnly, disabled: saving || Boolean(uploadAction), onPreview, onRemove };

  if (item.kind !== CHECKLIST_KIND.CONVENCIONAL || item.tanque_vazio) {
    return (
      <div className="flex flex-wrap items-start gap-2">
        {photos.map((photo) => (
          <PhotoThumbnail key={photo.url} photo={photo} label={t(`${prefix}.photoAlt`)} {...thumbnailProps} />
        ))}
        {!readOnly ? (
          <>
            <PhotoButton {...buttonProps} />
            <PhotoButton gallery {...buttonProps} />
          </>
        ) : null}
      </div>
    );
  }

  const groups = new Map(VASILHAME_PHOTO_TYPES.map((model) => [model, []]));
  for (const photo of photos) {
    const model = item.foto_modelos?.[photo.url];
    (groups.get(model) || groups.get('outros')).push(photo);
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {Array.from(groups, ([model, group]) => {
        const captured = group.length > 0;
        if (readOnly && !captured) return null;
        const label = t(`${prefix}.photoModels.${model}.label`);
        return (
          <div
            key={model}
            role="group"
            aria-label={label}
            className={cn(
              'relative flex min-w-0 flex-col rounded-lg border bg-card shadow-sm',
              model === 'outros' && 'col-span-full',
              captured && 'border-emerald-300 bg-emerald-50 text-emerald-900'
            )}
          >
            {readOnly ? (
              <p className="px-2 py-2 text-xs font-medium sm:px-3">{label}</p>
            ) : (
              <>
                <PhotoButton model={model} {...buttonProps} />
                <PhotoButton model={model} gallery {...buttonProps} />
              </>
            )}
            {captured ? (
              <div className="flex flex-wrap items-end gap-2 px-2 pb-2 sm:px-3">
                {group.map((photo) => (
                  <PhotoThumbnail key={photo.url} photo={photo} label={label} {...thumbnailProps} />
                ))}
                <CheckCircle2
                  aria-label={t(`${prefix}.photoCaptured`)}
                  className="ml-auto h-4 w-4 text-emerald-700"
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
