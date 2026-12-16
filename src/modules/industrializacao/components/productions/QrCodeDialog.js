import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Copy, Download, Check, ExternalLink } from 'lucide-react';
export default function QrCodeDialog({ open, onOpenChange, token, lotLabel }) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    const wrapperRef = useRef(null);
    if (!token)
        return null;
    const baseUrl = (import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/+$/, '');
    const publicUrl = `${baseUrl}/consulta/${token}`;
    const handleCopy = () => {
        navigator.clipboard.writeText(publicUrl).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        });
    };
    const handleOpen = () => {
        window.open(publicUrl, '_blank');
    };
    const handleDownload = () => {
        const svg = wrapperRef.current?.querySelector('svg');
        if (!svg)
            return;
        const svgData = new XMLSerializer().serializeToString(svg);
        const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            canvas.width = 400;
            canvas.height = 400;
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, 400, 400);
            ctx.drawImage(img, 0, 0, 400, 400);
            URL.revokeObjectURL(url);
            const link = document.createElement('a');
            link.download = `qr-${(lotLabel || token).replace(/[^a-zA-Z0-9-]/g, '')}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();
        };
        img.src = url;
    };
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-sm", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { className: "text-center", children: t('production.qr.title') }) }), _jsxs("div", { className: "flex flex-col items-center gap-4 py-2", children: [lotLabel && (_jsx("p", { className: "text-xs text-muted-foreground text-center font-medium", children: lotLabel })), _jsx("div", { ref: wrapperRef, className: "p-4 bg-card border-2 border-border rounded-xl", children: _jsx(QRCodeSVG, { value: publicUrl, size: 200, level: "M" }) }), _jsx("div", { className: "w-full bg-muted/50 rounded-lg p-2.5 text-[10px] font-mono break-all text-gray-500 max-h-16 overflow-y-auto", children: publicUrl }), _jsxs("div", { className: "flex gap-2 w-full", children: [_jsxs(Button, { variant: "outline", size: "sm", onClick: handleCopy, className: "flex-1 gap-1.5 text-xs", children: [copied ? _jsx(Check, { className: "w-3 h-3" }) : _jsx(Copy, { className: "w-3 h-3" }), copied ? t('production.qr.copied') : t('production.qr.copy')] }), _jsxs(Button, { variant: "outline", size: "sm", onClick: handleOpen, className: "flex-1 gap-1.5 text-xs", children: [_jsx(ExternalLink, { className: "w-3 h-3" }), " ", t('production.qr.open')] }), _jsxs(Button, { variant: "outline", size: "sm", onClick: handleDownload, className: "flex-1 gap-1.5 text-xs", children: [_jsx(Download, { className: "w-3 h-3" }), " ", t('production.qr.png')] })] })] })] }) }));
}
