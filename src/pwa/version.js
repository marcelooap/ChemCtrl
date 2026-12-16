export function getInstalledVersion() {
    if (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__) {
        return __APP_VERSION__;
    }
    return import.meta.env.VITE_APP_VERSION || '1.0.0';
}
export async function fetchVersionInfo() {
    try {
        const resp = await fetch(`/version.json?_=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' },
        });
        if (!resp.ok)
            return null;
        return (await resp.json());
    }
    catch {
        return null;
    }
}
export async function fetchAvailableVersion() {
    const info = await fetchVersionInfo();
    return info?.version ?? null;
}
