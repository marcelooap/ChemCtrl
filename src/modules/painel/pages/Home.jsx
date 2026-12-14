import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Factory, ArrowRightLeft, Filter, ArrowRight, Cylinder } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { getAccessibleModules, resolveModuleEntryRoute } from '@/lib/modules/access';
import { MODULE_IDS } from '@/lib/modules/catalog';
import { countFiltracaoPendentes } from '@filtracao/lib/pendentesCount';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@shared/components/ui/card';
import { Button } from '@shared/components/ui/button';
import { cn } from '@shared/lib/utils';

const CARD_META = {
  [MODULE_IDS.INDUSTRIALIZACAO]: {
    icon: Factory,
    accent: '#2575D1',
  },
  [MODULE_IDS.TRANSBORDO]: {
    icon: ArrowRightLeft,
    accent: '#0D9488',
  },
  [MODULE_IDS.FILTRACAO]: {
    icon: Filter,
    accent: '#EA580C',
  },
};

function ModuleCard({ mod, user, t, pendingTanques = 0 }) {
  const meta = CARD_META[mod.id] || {};
  const Icon = meta.icon || Factory;
  const to = resolveModuleEntryRoute(user, mod.id);
  const accent = meta.accent || mod.accent;
  const showPendentes = mod.id === MODULE_IDS.FILTRACAO && pendingTanques > 0;

  return (
    <Card
      className={cn(
        'min-w-0 flex flex-col rounded-[20px] border border-border/80 bg-card',
        'shadow-[0_8px_28px_rgba(15,23,42,0.06)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.28)]',
        'transition-[transform,box-shadow,border-color] duration-200 ease-out',
        'hover:-translate-y-1',
        'hover:shadow-[0_16px_40px_rgba(15,23,42,0.10)] dark:hover:shadow-[0_16px_40px_rgba(0,0,0,0.4)]',
        'hover:border-[var(--module-accent)]'
      )}
      style={{ '--module-accent': accent }}
    >
      <CardHeader className="pb-3 pt-6 px-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-xl">{t(mod.titleKey)}</CardTitle>
              {showPendentes && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full',
                    'border border-amber-200 bg-amber-500 px-2.5 py-1',
                    'text-xs font-semibold text-white shadow-sm',
                    'dark:border-amber-400/40'
                  )}
                  title={t('painel.home.filtracaoPendentesHint', { count: pendingTanques })}
                >
                  <Cylinder className="h-3.5 w-3.5" aria-hidden />
                  {t('painel.home.filtracaoPendentes', { count: pendingTanques })}
                </span>
              )}
            </div>
            <CardDescription className="mt-2 text-sm leading-relaxed">
              {t(mod.descriptionKey)}
            </CardDescription>
          </div>
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm"
            style={{ background: accent }}
          >
            <Icon className="w-6 h-6 text-white" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-6 pb-6 mt-auto">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <span className="inline-flex w-fit items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            {t('moduleSelection.accessGranted')}
          </span>
          <Button
            asChild
            className="w-full sm:w-auto text-white"
            style={{ background: accent }}
          >
            <Link to={to}>
              {t('painel.home.openModule')}
              <ArrowRight className="w-4 h-4" />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Home() {
  const { t } = useTranslation();
  const { user } = useInternalAuth();
  const modules = useMemo(() => getAccessibleModules(user), [user]);
  const [pendentesFiltracao, setPendentesFiltracao] = useState(0);

  const primaryModules = useMemo(
    () => modules.filter((mod) => mod.id !== MODULE_IDS.FILTRACAO),
    [modules]
  );
  const filtracaoModule = useMemo(
    () => modules.find((mod) => mod.id === MODULE_IDS.FILTRACAO) || null,
    [modules]
  );

  useEffect(() => {
    if (!filtracaoModule) {
      setPendentesFiltracao(0);
      return undefined;
    }

    let cancelled = false;
    countFiltracaoPendentes()
      .then((count) => {
        if (!cancelled) setPendentesFiltracao(count);
      })
      .catch(() => {
        if (!cancelled) setPendentesFiltracao(0);
      });

    return () => {
      cancelled = true;
    };
  }, [filtracaoModule]);

  return (
    <div className="h-full min-h-0 overflow-y-auto w-full space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t('moduleSelection.title')}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">{t('moduleSelection.subtitle')}</p>
      </div>

      {modules.length === 0 ? (
        <Card className="max-w-lg">
          <CardHeader>
            <CardTitle className="text-lg">{t('moduleSelection.emptyTitle')}</CardTitle>
            <CardDescription>{t('moduleSelection.emptyDescription')}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-4 lg:space-y-6">
          {primaryModules.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
              {primaryModules.map((mod) => (
                <ModuleCard key={mod.id} mod={mod} user={user} t={t} />
              ))}
            </div>
          )}
          {filtracaoModule && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
              <ModuleCard
                mod={filtracaoModule}
                user={user}
                t={t}
                pendingTanques={pendentesFiltracao}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
