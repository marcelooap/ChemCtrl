import { jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
const FieldLabel = ({ children, auto }) => {
    const { t } = useTranslation();
    return (_jsxs("label", { className: "text-xs font-medium block mb-1", children: [children, " ", auto && _jsxs("span", { className: "text-muted-foreground/60", children: ["(", t('transfer.fieldLabel.auto'), ")"] })] }));
};
export default FieldLabel;
