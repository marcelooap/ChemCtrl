import InsumosTab from '@filtracao/components/filtracao/InsumosTab';

export default function Insumos({ readOnly = false }) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden gap-3">
      <div className="shrink-0">
        <h1 className="text-2xl font-bold text-foreground leading-tight">Insumos</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Elementos filtrantes em estoque
        </p>
      </div>
      <InsumosTab readOnly={readOnly} />
    </div>
  );
}
