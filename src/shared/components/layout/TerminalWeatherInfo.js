import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { useLocation } from 'react-router-dom';
import { getModuleHeaderLabel } from '@/lib/modules/catalog';
import { Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudOff, CloudRain, CloudSnow, CloudSun, Loader2, MapPin, Sun, } from 'lucide-react';
import { useMacaeWeather, weatherCodeIconKind, weatherCodeLabel, } from '@shared/hooks/useMacaeWeather';
import { cn } from '@shared/lib/utils';
const ICON_CLASS = 'w-3.5 h-3.5 shrink-0';
function WeatherConditionIcon({ kind, className, }) {
    const props = { className: cn(ICON_CLASS, className), 'aria-hidden': true };
    switch (kind) {
        case 'clear':
            return _jsx(Sun, { ...props, className: cn(props.className, 'text-amber-500') });
        case 'mostlyClear':
            return _jsx(Sun, { ...props, className: cn(props.className, 'text-amber-400') });
        case 'partlyCloudy':
            return _jsx(CloudSun, { ...props, className: cn(props.className, 'text-sky-500') });
        case 'cloudy':
            return _jsx(Cloud, { ...props, className: cn(props.className, 'text-slate-400') });
        case 'fog':
            return _jsx(CloudFog, { ...props, className: cn(props.className, 'text-slate-400') });
        case 'drizzle':
            return _jsx(CloudDrizzle, { ...props, className: cn(props.className, 'text-sky-400') });
        case 'rain':
        case 'showers':
            return _jsx(CloudRain, { ...props, className: cn(props.className, 'text-blue-500') });
        case 'snow':
        case 'snowShowers':
            return _jsx(CloudSnow, { ...props, className: cn(props.className, 'text-sky-300') });
        case 'thunderstorm':
            return _jsx(CloudLightning, { ...props, className: cn(props.className, 'text-violet-500') });
        case 'thunderstormHail':
            return _jsx(CloudHail, { ...props, className: cn(props.className, 'text-violet-500') });
        default:
            return _jsx(Cloud, { ...props, className: cn(props.className, 'text-muted-foreground') });
    }
}
export function TerminalWeatherInfo() {
    const { pathname } = useLocation();
    const moduleLabel = getModuleHeaderLabel(pathname);
    const { weather, error, loading } = useMacaeWeather();
    let weatherContent;
    if (loading && !weather) {
        weatherContent = (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: cn(ICON_CLASS, 'animate-spin text-muted-foreground'), "aria-hidden": true }), _jsx("span", { children: "Carregando clima\u2026" })] }));
    }
    else if (weather) {
        const temp = Math.round(weather.temperatureC);
        const condition = weatherCodeLabel(weather.weatherCode);
        const precip = Math.round(weather.precipitationProbability);
        const iconKind = weatherCodeIconKind(weather.weatherCode);
        weatherContent = (_jsxs(_Fragment, { children: [_jsx(WeatherConditionIcon, { kind: iconKind }), _jsxs("span", { children: [temp, "\u00B0C \u00B7 ", condition, " \u00B7 ", precip, "% precipita\u00E7\u00E3o"] })] }));
    }
    else if (error) {
        weatherContent = (_jsxs(_Fragment, { children: [_jsx(CloudOff, { className: cn(ICON_CLASS, 'text-muted-foreground'), "aria-hidden": true }), _jsx("span", { children: "Clima indispon\u00EDvel" })] }));
    }
    else {
        weatherContent = _jsx("span", { children: "\u2014" });
    }
    return (_jsxs("div", { className: "hidden sm:flex items-start gap-3 min-w-0 text-left pr-3", children: [moduleLabel ? (_jsx("p", { className: "shrink-0 text-sm font-semibold text-foreground leading-tight pt-0.5 pr-3 border-r border-border", children: moduleLabel })) : null, _jsxs("div", { className: "min-w-0", children: [_jsxs("p", { className: "flex items-center gap-1.5 text-sm font-medium text-foreground truncate leading-tight", children: [_jsx(MapPin, { className: "w-3.5 h-3.5 shrink-0 text-[#2575D1]", "aria-hidden": true }), _jsx("span", { className: "truncate", children: "Terminal Imboassica, Maca\u00E9 \u2013 RJ" })] }), _jsx("p", { className: "flex items-center gap-1.5 text-[11px] text-muted-foreground truncate leading-tight mt-0.5", children: weatherContent })] })] }));
}
