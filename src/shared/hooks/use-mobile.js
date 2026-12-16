import * as React from "react";
const MOBILE_BREAKPOINT = 768;
/** Phones + tablets (abaixo do `lg` do Tailwind) — telas menores que desktop. */
const COMPACT_BREAKPOINT = 1024;
function useBreakpointMatch(breakpointPx) {
    const [matches, setMatches] = React.useState(undefined);
    React.useEffect(() => {
        const mql = window.matchMedia(`(max-width: ${breakpointPx - 1}px)`);
        const onChange = () => {
            setMatches(window.innerWidth < breakpointPx);
        };
        mql.addEventListener("change", onChange);
        setMatches(window.innerWidth < breakpointPx);
        return () => mql.removeEventListener("change", onChange);
    }, [breakpointPx]);
    return !!matches;
}
export function useIsMobile() {
    return useBreakpointMatch(MOBILE_BREAKPOINT);
}
/** Tablet/phone: viewport < 1024px. */
export function useIsCompactViewport() {
    return useBreakpointMatch(COMPACT_BREAKPOINT);
}
