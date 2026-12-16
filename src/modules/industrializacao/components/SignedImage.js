import { jsx as _jsx } from "react/jsx-runtime";
import { useSignedUrl } from '@industrializacao/hooks/useSignedUrl';
/**
 * SignedImage — displays an image from a private Supabase Storage bucket.
 * Automatically generates a signed URL and shows a placeholder while loading.
 */
export default function SignedImage({ url, alt = '', className = '', fallbackClassName = '' }) {
    const { signedUrl, loading } = useSignedUrl(url);
    if (loading || !signedUrl) {
        return _jsx("div", { className: `${fallbackClassName || className} bg-muted animate-pulse` });
    }
    return _jsx("img", { src: signedUrl, alt: alt, className: className });
}
