import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload, Loader2, CheckCircle2 } from 'lucide-react';
import { Label } from '@shared/components/ui/label';
// eslint-disable-next-line
import { uploadFileToSupabase } from '@industrializacao/api/storage'; // storage module (split from supabaseClient)
const BUCKET = 'equipamentos-lab';
export default function UploadField({ label, value, onChange, accept = '*' }) {
    const { t } = useTranslation();
    const [uploading, setUploading] = useState(false);
    const handleFile = async (e) => {
        const file = e.target.files?.[0];
        if (!file)
            return;
        setUploading(true);
        try {
            const path = await uploadFileToSupabase(file, BUCKET);
            onChange(path);
        }
        catch (err) {
            alert(t('quality.equipment.upload.uploadError', { message: err.message }));
        }
        finally {
            setUploading(false);
            e.target.value = '';
        }
    };
    return (_jsxs("div", { children: [label && _jsx(Label, { className: "text-xs", children: label }), _jsx("div", { className: "mt-1", children: _jsxs("label", { className: "flex items-center gap-2 px-3 py-2 rounded-md border border-input cursor-pointer hover:bg-accent text-xs text-gray-600 transition-colors", children: [uploading ? _jsx(Loader2, { className: "w-3.5 h-3.5 animate-spin" })
                            : value ? _jsx(CheckCircle2, { className: "w-3.5 h-3.5 text-green-600" })
                                : _jsx(Upload, { className: "w-3.5 h-3.5" }), _jsx("span", { className: "truncate", children: uploading ? t('quality.equipment.upload.uploading') : value ? (value.split('/').pop() || t('quality.equipment.upload.uploaded')) : t('quality.equipment.upload.selectFile') }), _jsx("input", { type: "file", accept: accept, className: "hidden", onChange: handleFile })] }) })] }));
}
