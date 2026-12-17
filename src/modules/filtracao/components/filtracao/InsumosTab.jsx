import { useState, useEffect } from "react";
import { entities } from "@transbordo/services/entities";
import { Plus, Trash2, CirclePlay, Pencil } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@shared/components/ui/alert-dialog";
import EntradaElementosModal from "@filtracao/components/filtracao/EntradaElementosModal";
import ElementoEditModal from "@filtracao/components/filtracao/ElementoEditModal";
import { formatVolume } from "@transbordo/lib/format";
import {
  generateProximosCodigosFiltro,
  allocateProximosCodigosFiltro,
  volumeTotalPorFiltro,
  promoverFiltroEmUso,
  statusElementoBadgeClass,
  alignFiltracoesComVasilhames,
  aplicarFiltroEmUsoNasPendentes,
  vincularFiltroPendenteAoFiltroEmUso,
} from "@transbordo/lib/filtracao";
import { peekScrollAnchor, scheduleScrollRestore } from "@shared/lib/preserveScroll";

const formatDate = (d) => {
  if (!d) return "—";
  const date = new Date(d + "T00:00:00");
  return date.toLocaleDateString("pt-BR");
};

export default function InsumosTab({ readOnly = false }) {
  const [elementos, setElementos] = useState([]);
  const [volumeMap, setVolumeMap] = useState(new Map());
  const [modalOpen, setModalOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingElemento, setEditingElemento] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const [elems, aligned] = await Promise.all([
        entities.elementos_filtrantes.list("-created_date"),
        alignFiltracoesComVasilhames(entities, { persist: !readOnly }),
      ]);
      let filtracaoRows = aligned.rows;
      const emUso = (elems || []).find((e) => e.status === "Em uso");
      if (emUso) {
        filtracaoRows = aplicarFiltroEmUsoNasPendentes(filtracaoRows, emUso);
        if (!readOnly) {
          try {
            const synced = await vincularFiltroPendenteAoFiltroEmUso(entities, emUso, {
              filtracoes: aligned.rows,
            });
            filtracaoRows = synced.rows;
          } catch (err) {
            console.error(
              "[Insumos] Falha ao alinhar filtro dos pendentes de análise:",
              err
            );
          }
        }
      }
      setElementos(elems);
      setVolumeMap(volumeTotalPorFiltro(filtracaoRows));
    } catch {
      if (!silent) {
        setElementos([]);
        setVolumeMap(new Map());
      }
    }
    if (!silent) setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const sorted = [...elementos].sort((a, b) => {
    const aUso = a.status === "Em uso" ? 0 : 1;
    const bUso = b.status === "Em uso" ? 0 : 1;
    if (aUso !== bUso) return aUso - bUso;
    const na = parseInt(String(a.codigo || "").replace(/\D/g, ""), 10) || 0;
    const nb = parseInt(String(b.codigo || "").replace(/\D/g, ""), 10) || 0;
    return na - nb;
  });

  const handleEntrada = async ({ data_compra, tipo, marca, quantidade }) => {
    setSaving(true);
    try {
      const codigos = await allocateProximosCodigosFiltro(elementos, quantidade);
      if (codigos.length === 0) return;
      await entities.elementos_filtrantes.bulkCreate(
        codigos.map((codigo) => ({
          codigo,
          tipo: tipo || "Cartucho",
          marca: marca || "",
          data_compra: data_compra || null,
          status: "Almoxarifado",
        }))
      );
      await loadData();
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleColocarEmUso = async (el) => {
    if (el.status === "Em uso") return;
    try {
      await promoverFiltroEmUso(entities, el.id, elementos);
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleEdit = (el) => {
    setEditingElemento(el);
    setEditOpen(true);
  };

  const handleEditSave = async (data) => {
    if (!editingElemento) return;
    const id = editingElemento.id;
    const snap = peekScrollAnchor();
    setSaving(true);
    try {
      let nextRow = { ...editingElemento, ...data };
      if (data.status === "Em uso" && editingElemento.status !== "Em uso") {
        await promoverFiltroEmUso(entities, id, elementos);
        nextRow = {
          ...nextRow,
          status: "Em uso",
          marca: data.marca,
          tipo: data.tipo,
          data_compra: data.data_compra,
        };
        await entities.elementos_filtrantes.update(id, {
          marca: data.marca,
          tipo: data.tipo,
          data_compra: data.data_compra,
        });
      } else {
        await entities.elementos_filtrantes.update(id, data);
      }
      setEditOpen(false);
      setEditingElemento(null);
      setElementos((prev) => prev.map((el) => (el.id === id ? nextRow : el)));
      await loadData({ silent: true });
    } finally {
      setSaving(false);
      scheduleScrollRestore(snap);
    }
  };

  const handleDelete = async () => {
    const id = deleteId;
    const snap = peekScrollAnchor();
    setDeleteId(null);
    setElementos((prev) => prev.filter((el) => el.id !== id));
    try {
      await entities.elementos_filtrantes.delete(id);
      await loadData({ silent: true });
    } catch {
      await loadData({ silent: true });
    }
    scheduleScrollRestore(snap);
  };

  const emUsoCount = elementos.filter((e) => e.status === "Em uso").length;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden gap-3">
      <div className="shrink-0 flex items-center justify-between gap-4 flex-wrap">
        <p className="text-sm text-muted-foreground">
          {elementos.length} elemento(s) filtrante(s)
          {emUsoCount > 0 ? ` · ${emUsoCount} em uso` : ""}
        </p>
        {!readOnly && (
          <Button
            onClick={() => setModalOpen(true)}
            className="bg-primary hover:bg-primary/90 gap-2 h-9"
          >
            <Plus className="w-4 h-4" />
            Entrada de elementos
          </Button>
        )}
      </div>

      <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="overflow-auto flex-1 min-h-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10">
                <th className="px-4 py-3 font-medium">ID</th>
                <th className="px-4 py-3 font-medium">Tipo</th>
                <th className="px-4 py-3 font-medium">Marca</th>
                <th className="px-4 py-3 font-medium">Data da compra</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Volume total (L)</th>
                {!readOnly && <th className="px-4 py-3 font-medium">Ações</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={readOnly ? 6 : 7} className="px-4 py-8 text-center text-muted-foreground">
                    Carregando insumos...
                  </td>
                </tr>
              ) : sorted.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 6 : 7} className="px-4 py-8 text-center text-muted-foreground">
                    Nenhum elemento filtrante cadastrado.
                    {!readOnly && (
                      <span className="block text-xs mt-1">
                        Use &quot;Entrada de elementos&quot; para registrar cartuchos.
                      </span>
                    )}
                  </td>
                </tr>
              ) : (
                sorted.map((el) => {
                  const emUso = el.status === "Em uso";
                  const descartado = el.status === "Descartado";
                  const vol = volumeMap.get(el.id) || 0;
                  return (
                    <tr
                      key={el.id}
                      className={`border-b border-border last:border-0 transition-colors ${
                        emUso
                          ? "bg-emerald-50/80 dark:bg-emerald-950/30 ring-1 ring-inset ring-emerald-200/80"
                          : descartado
                            ? "opacity-70 hover:bg-muted/40"
                            : "hover:bg-muted/40"
                      }`}
                    >
                      <td className="px-4 py-3 font-medium text-primary">
                        {el.codigo || "—"}
                      </td>
                      <td className="px-4 py-3 text-foreground">{el.tipo || "Cartucho"}</td>
                      <td className="px-4 py-3 text-foreground">{el.marca || "—"}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {formatDate(el.data_compra)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${statusElementoBadgeClass(
                            el.status
                          )}`}
                        >
                          {el.status || "Almoxarifado"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-foreground font-medium tabular-nums">
                        {formatVolume(vol, { empty: "0" })}
                      </td>
                      {!readOnly && (
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1">
                            {!emUso && !descartado && (
                              <RowActionButton
                                tone="success"
                                onClick={() => handleColocarEmUso(el)}
                                title="Colocar em uso"
                              >
                                <CirclePlay />
                              </RowActionButton>
                            )}
                            <RowActionButton onClick={() => handleEdit(el)} title="Editar">
                              <Pencil />
                            </RowActionButton>
                            <RowActionButton tone="danger" onClick={() => setDeleteId(el.id)} title="Excluir">
                              <Trash2 />
                            </RowActionButton>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {!readOnly && (
        <EntradaElementosModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onSave={handleEntrada}
          saving={saving}
          proximosPreview={generateProximosCodigosFiltro(elementos, 1)[0] || "F001"}
        />
      )}

      {!readOnly && (
        <ElementoEditModal
          open={editOpen}
          onClose={() => {
            setEditOpen(false);
            setEditingElemento(null);
          }}
          onSave={handleEditSave}
          elemento={editingElemento}
          saving={saving}
        />
      )}

      {!readOnly && (
      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir este elemento filtrante? Filtrações
              vinculadas perderão a referência ao filtro.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      )}
    </div>
  );
}
