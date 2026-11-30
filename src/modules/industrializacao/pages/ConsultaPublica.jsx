import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { fetchPublicLotInfo, fetchPublicCoaData, fetchPublicSdsSignedUrl, fetchPublicRawMaterialInfo } from '@industrializacao/api/publicApi';
import { openProtectedPdf, revokeBlobUrl } from '@industrializacao/lib/protectedDocument';
import publicI18n, { initPublicI18n } from '@/i18n/publicI18n';
import { fmtDate } from '@/i18n/formatters';
import { FileText, Download, Loader2, ShieldCheck, Package, Calendar, Building2, Hash, AlertCircle, Eye } from 'lucide-react';
import PublicRawMaterialView from '@industrializacao/components/consulta/PublicRawMaterialView';
import PublicQualityControlView from '@industrializacao/components/consulta/PublicQualityControlView';

const LOGO_URL = 'https://media.base44.com/images/public/6a3bc68b6dcf809125758419/afb4730f3_image.png';

const parseArr = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try { const p = typeof val === 'string' ? JSON.parse(val) : val; return Array.isArray(p) ? p : []; } catch { return []; }
};

const fmtDateEn = (d) => fmtDate(d, undefined, 'en');

function useForceLightMode() {
  useEffect(() => {
    const html = document.documentElement;
    const hadDark = html.classList.contains('dark');
    html.classList.remove('dark');
    html.classList.add('light');
    html.style.colorScheme = 'light';
    return () => {
      html.classList.remove('light');
      html.style.colorScheme = '';
      if (hadDark) html.classList.add('dark');
    };
  }, []);
}

function ConsultaPublicaPage() {
  const { t } = useTranslation();
  const { token } = useParams();
  const [lotInfo, setLotInfo] = useState(null);
  const [rawMaterialInfo, setRawMaterialInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [coaLoading, setCoaLoading] = useState(false);
  const [sdsLoading, setSdsLoading] = useState(false);
  const [pdfViewer, setPdfViewer] = useState(null);
  const [qcViewer, setQcViewer] = useState(null);

  useForceLightMode();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchPublicLotInfo(token);
        if (cancelled) return;
        if (data?.product) {
          setLotInfo(data);
          return;
        }

        const mpData = await fetchPublicRawMaterialInfo(token).catch(() => null);
        if (cancelled) return;
        if (mpData?.mp_name || mpData?.type === 'raw_material') {
          setRawMaterialInfo(mpData);
          return;
        }

        setNotFound(true);
      } catch (e) {
        if (cancelled) return;
        try {
          const mpData = await fetchPublicRawMaterialInfo(token);
          if (cancelled) return;
          if (mpData?.mp_name || mpData?.type === 'raw_material') {
            setRawMaterialInfo(mpData);
            return;
          }
        } catch (_mpErr) {
          /* fall through */
        }
        setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    return () => {
      if (pdfViewer?.revoke) {
        pdfViewer.revoke();
      } else if (pdfViewer?.url) {
        revokeBlobUrl(pdfViewer.url);
      }
    };
  }, [pdfViewer]);

  const handleViewQualityControl = async () => {
    setCoaLoading(true);
    try {
      const coaData = await fetchPublicCoaData(token);
      if (!coaData || !coaData.result) {
        alert(t('publicTraceability.coa.notAvailable'));
        return;
      }
      const result = {
        ...coaData.result,
        results: parseArr(coaData.result.results),
      };
      setQcViewer({
        title: t('publicTraceability.coa.viewerTitle', {
          lot: result.lot || lotInfo?.lot,
        }),
        result,
      });
    } catch (e) {
      alert(t('publicTraceability.coa.generateError'));
    } finally {
      setCoaLoading(false);
    }
  };

  const closePdfViewer = () => {
    if (pdfViewer?.revoke) {
      pdfViewer.revoke();
    } else if (pdfViewer?.isBlob && pdfViewer.url) {
      revokeBlobUrl(pdfViewer.url);
    }
    setPdfViewer(null);
  };

  const closeQcViewer = () => setQcViewer(null);

  const handleSDS = async (view) => {
    setSdsLoading(true);
    try {
      const data = await fetchPublicSdsSignedUrl(token);
      if (!data?.signed_url) {
        alert(t('publicTraceability.sds.notAvailable'));
        return;
      }
      const filename = data.fds_filename || 'sds.pdf';
      const { objectUrl, revoke } = await openProtectedPdf({
        signedUrl: data.signed_url,
        filename,
        mode: view ? 'view' : 'download',
      });

      if (view) {
        setPdfViewer({
          url: objectUrl,
          title: t('publicTraceability.sds.viewerTitle', { lot: lotInfo?.lot }),
          downloadName: filename,
          isBlob: true,
          allowDownload: true,
          revoke,
        });
      }
    } catch (e) {
      alert(t('publicTraceability.sds.fetchError'));
    } finally {
      setSdsLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-gray-50 to-gray-100" style={{ colorScheme: 'light' }}>
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin" style={{ color: '#1e56a0' }} />
          <p className="text-sm text-gray-500">{t('publicTraceability.loading')}</p>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-gray-50 to-gray-100 p-4" style={{ colorScheme: 'light' }}>
        <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-gray-200 p-8 text-center">
          <img src={LOGO_URL} alt="ChemCtrl" className="h-12 mx-auto mb-4 object-contain" />
          <AlertCircle className="w-12 h-12 mx-auto mb-3 text-gray-400" />
          <h1 className="text-xl font-bold text-gray-800 mb-2">{t('publicTraceability.notFound.title')}</h1>
          <p className="text-sm text-gray-500">
            {t('publicTraceability.notFound.message')}
            <br />{t('publicTraceability.notFound.hint')}
          </p>
        </div>
      </div>
    );
  }

  if (rawMaterialInfo) {
    return <PublicRawMaterialView data={rawMaterialInfo} />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 py-4 px-4 sm:py-8" style={{ colorScheme: 'light' }}>
      <div className="max-w-lg mx-auto">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden mb-4">
          <div className="px-6 py-4 flex items-center justify-between" style={{ background: '#1e56a0' }}>
            <span className="text-white text-lg font-bold">{t('publicTraceability.header.brand')}</span>
            <span className="text-white text-xs font-medium opacity-90">{t('publicTraceability.header.subtitle')}</span>
          </div>
          <div className="px-6 py-5">
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck className="w-4 h-4" style={{ color: '#00875a' }} />
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">{t('publicTraceability.verified')}</p>
            </div>
            <h1 className="text-xl font-bold text-gray-800">{lotInfo.product}</h1>
            <p className="text-sm text-gray-500">{t('publicTraceability.lotLabel', { lot: lotInfo.lot })}</p>
          </div>
        </div>

        {/* Lot Details */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 mb-4">
          <h2 className="text-sm font-semibold text-gray-900 mb-4">{t('publicTraceability.sections.lotInfo')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-start gap-3">
              <Package className="w-4 h-4 mt-0.5 text-gray-400 shrink-0" />
              <div>
                <p className="text-xs text-gray-500">{t('publicTraceability.fields.product')}</p>
                <p className="text-sm font-medium text-gray-800">{lotInfo.product}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Building2 className="w-4 h-4 mt-0.5 text-gray-400 shrink-0" />
              <div>
                <p className="text-xs text-gray-500">{t('publicTraceability.fields.client')}</p>
                <p className="text-sm font-medium text-gray-800">{lotInfo.client || '—'}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Hash className="w-4 h-4 mt-0.5 text-gray-400 shrink-0" />
              <div>
                <p className="text-xs text-gray-500">{t('publicTraceability.fields.lotNumber')}</p>
                <p className="text-sm font-medium text-gray-800">{lotInfo.lot}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 mt-0.5 text-gray-400 shrink-0" />
              <div>
                <p className="text-xs text-gray-500">{t('publicTraceability.fields.mfgDate')}</p>
                <p className="text-sm font-medium text-gray-800">{fmtDateEn(lotInfo.mfg_date)}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 mt-0.5 text-gray-400 shrink-0" />
              <div>
                <p className="text-xs text-gray-500">{t('publicTraceability.fields.expiryDate')}</p>
                <p className="text-sm font-medium text-gray-800">{fmtDateEn(lotInfo.expiry_date)}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 mt-0.5 text-gray-400 shrink-0" />
              <div>
                <p className="text-xs text-gray-500">{t('publicTraceability.fields.situation')}</p>
                {lotInfo.status === 'Finalizado' ? (
                  <span className="inline-block text-xs font-bold px-2.5 py-0.5 rounded-full mt-0.5" style={{ color: '#00875a', background: '#dcfce7' }}>{t('publicTraceability.status.released')}</span>
                ) : (
                  <span className="inline-block text-xs font-bold px-2.5 py-0.5 rounded-full mt-0.5" style={{ color: '#dc2626', background: '#fee2e2' }}>{t('publicTraceability.status.blocked')}</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Controle de Qualidade (ensaios + resultado — só visualização) */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 mb-4">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-gray-900">{t('publicTraceability.sections.coa')}</h2>
              <p className="text-xs text-gray-500">{t('publicTraceability.sections.coaSubtitle')}</p>
            </div>
            {lotInfo.has_coa ? (
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-green-100 text-green-700">{t('publicTraceability.coa.available')}</span>
            ) : (
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-500">{t('publicTraceability.coa.unavailable')}</span>
            )}
          </div>
          {lotInfo.has_coa ? (
            <button
              type="button"
              onClick={handleViewQualityControl}
              disabled={coaLoading}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 text-sm font-medium transition-colors hover:bg-blue-50 disabled:opacity-50"
              style={{ borderColor: '#1e56a0', color: '#1e56a0' }}
            >
              {coaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
              {t('publicTraceability.coa.view')}
            </button>
          ) : (
            <div className="flex items-center gap-2 p-4 rounded-xl bg-gray-100">
              <FileText className="w-4 h-4 text-gray-400 shrink-0" />
              <p className="text-sm text-gray-500">{t('publicTraceability.coa.notAvailable')}</p>
            </div>
          )}
        </div>

        {/* SDS Section */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-gray-900">{t('publicTraceability.sections.sds')}</h2>
              <p className="text-xs text-gray-500">{t('publicTraceability.sections.sdsSubtitle')}</p>
            </div>
            {lotInfo.has_sds ? (
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-green-100 text-green-700">{t('publicTraceability.sds.available')}</span>
            ) : (
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-500">{t('publicTraceability.sds.unavailable')}</span>
            )}
          </div>
          {lotInfo.has_sds ? (
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => handleSDS(true)}
                disabled={sdsLoading}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 text-sm font-medium transition-colors hover:bg-blue-50 disabled:opacity-50"
                style={{ borderColor: '#1e56a0', color: '#1e56a0' }}
              >
                {sdsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                {t('publicTraceability.sds.view')}
              </button>
              <button
                onClick={() => handleSDS(false)}
                disabled={sdsLoading}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ background: '#1e56a0' }}
              >
                {sdsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {t('publicTraceability.sds.download')}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 p-4 rounded-xl bg-gray-100">
              <FileText className="w-4 h-4 text-gray-400 shrink-0" />
              <p className="text-sm text-gray-500">{t('publicTraceability.sds.notAvailable')}</p>
            </div>
          )}
        </div>

        {/* Controle de Qualidade — visualização (sem download) */}
        {qcViewer && (
          <div
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={closeQcViewer}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col border border-gray-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="flex items-center justify-between px-4 py-3 border-b border-gray-200 shrink-0"
                style={{ background: '#1e56a0' }}
              >
                <span className="text-white text-sm font-semibold">
                  {qcViewer.title}
                </span>
                <button
                  type="button"
                  onClick={closeQcViewer}
                  className="text-white text-xs font-medium px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30"
                >
                  {t('publicTraceability.coa.close')}
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-auto">
                <PublicQualityControlView result={qcViewer.result} />
              </div>
            </div>
          </div>
        )}

        {/* SDS PDF Viewer Overlay (download permitido só para FDS) */}
        {pdfViewer && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={closePdfViewer}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl h-[85vh] flex flex-col border border-gray-200" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200" style={{ background: '#1e56a0' }}>
                <span className="text-white text-sm font-semibold">{pdfViewer.title}</span>
                <div className="flex items-center gap-2">
                  {pdfViewer.allowDownload ? (
                    <a href={pdfViewer.url} download={pdfViewer.downloadName} className="text-white text-xs font-medium px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 flex items-center gap-1"><Download className="w-3.5 h-3.5" /> {t('publicTraceability.sds.downloadButton')}</a>
                  ) : null}
                  <button onClick={closePdfViewer} className="text-white text-xs font-medium px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30">{t('publicTraceability.coa.close')}</button>
                </div>
              </div>
              <iframe src={pdfViewer.url} className="flex-1 w-full rounded-b-2xl bg-white" title={pdfViewer.downloadName} />
            </div>
          </div>
        )}

        {/* Footer */}
        <p className="text-center text-xs text-gray-400 mt-6 leading-relaxed">
          {t('publicTraceability.footer')}<br />
          {t('publicTraceability.footerSub')}
        </p>
      </div>
    </div>
  );
}

export default function ConsultaPublica() {
  const [i18nReady, setI18nReady] = useState(false);

  useEffect(() => {
    initPublicI18n().then(() => setI18nReady(true));
  }, []);

  if (!i18nReady) {
    return (
      <ThemeProvider forcedTheme="light" enableSystem={false}>
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-gray-50 to-gray-100" style={{ colorScheme: 'light' }}>
          <Loader2 className="w-8 h-8 animate-spin" style={{ color: '#1e56a0' }} />
        </div>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider forcedTheme="light" enableSystem={false}>
      <I18nextProvider i18n={publicI18n}>
        <ConsultaPublicaPage />
      </I18nextProvider>
    </ThemeProvider>
  );
}
