import FiltracaoTab from '@filtracao/components/filtracao/FiltracaoTab';

export default function Filtracao({ readOnly = false, lockedCliente = '' }) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden gap-3">
      <div className="shrink-0">
        <h1 className="text-2xl font-bold text-foreground leading-tight">Filtração</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {readOnly
            ? 'Consulta de filtrações'
            : 'Controle de filtrações e elementos filtrantes em estoque'}
        </p>
      </div>
      <FiltracaoTab readOnly={readOnly} lockedCliente={lockedCliente} />
    </div>
  );
}
