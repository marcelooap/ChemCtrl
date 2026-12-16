import { jsx as _jsx } from "react/jsx-runtime";
import React from 'react';
import ReactDOM from 'react-dom/client';
// Deve vir antes de `App`: inicia o download das traduções em paralelo à avaliação do bundle.
import { i18nReady } from '@/i18n/bootstrap';
import { installStaleModuleRecovery } from '@/lib/staleModuleRecovery';
import App from '@/App.jsx';
import '@/index.css';
installStaleModuleRecovery();
i18nReady.then(() => {
    ReactDOM.createRoot(document.getElementById('root')).render(_jsx(App, {}));
    // Chunk separado e carregado após a 1ª renderização: o mapa de rotas não pesa na entrada.
    const installPrefetch = () => import('@/lib/routePrefetch')
        .then((m) => m.installRoutePrefetch())
        .catch(() => { });
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(installPrefetch, { timeout: 3000 });
    }
    else {
        setTimeout(installPrefetch, 1500);
    }
});
