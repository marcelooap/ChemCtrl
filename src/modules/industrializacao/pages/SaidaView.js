import { jsx as _jsx } from "react/jsx-runtime";
import SaidaView from '@transbordo/pages/SaidaView';
const BASE_PATH = '/saida';
/** Visualização completa da saída (Industrialização). */
export default function IndSaidaView() {
    return _jsx(SaidaView, { basePath: BASE_PATH });
}
