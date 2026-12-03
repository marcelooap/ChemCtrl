/**
 * Indicador visual de lote bloqueado: triângulo vermelho com exclamação.
 * Exclusivamente informativo — não altera a identificação do lote.
 */
export default function LotBlockedIndicator({
  className = '',
  title = 'Lote bloqueado – Não disponível para utilização.',
}) {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 ${className}`}
      title={title}
      aria-label={title}
      role="img"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        xmlns="http://www.w3.org/2000/svg"
        className="block"
        aria-hidden="true"
      >
        <path
          d="M8 1.5 L15 14.5 H1 Z"
          fill="#DC2626"
          stroke="#B91C1C"
          strokeWidth="0.75"
          strokeLinejoin="round"
        />
        <text
          x="8"
          y="12.2"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="8.5"
          fontWeight="700"
          fontFamily="system-ui, sans-serif"
        >
          !
        </text>
      </svg>
    </span>
  );
}
