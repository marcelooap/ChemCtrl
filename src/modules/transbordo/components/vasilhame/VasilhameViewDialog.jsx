import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { useToast } from "@shared/components/ui/use-toast";
import { FileDown, FileText, FlaskConical, Loader2 } from "lucide-react";
import {
  formatVolume,
  formatMass,
  parseDensidade,
  roundMass,
} from "@transbordo/lib/format";
import {
  aggregateComposicaoByLote,
  alignComposicaoKgToDensidade,
  loteExibidoDoVasilhame,
  getLoteEnvaseDate,
  LOTE_APORTE_ANTERIOR,
  repairVolumeFromDestinosPatch,
  resolveFracionadoFromTransbordos,
  resolveVasilhameDisplayMetrics,
  resolveVasilhameNumeroOp,
} from "@transbordo/lib/vasilhameComposicao";
import { isDestinoEmbalagemUnitaria, isVasilhameLegadoEmbalado } from "@transbordo/lib/tiposEmbalagem";
import { entities } from "@transbordo/services/entities";
import { listTbVasilhameExitHistory } from "@transbordo/lib/vasilhameExitHistory";
import {
  collectConvencionalItemsForVasilhame,
  resolveVasilhameExpedidoDisplay,
} from "@transbordo/lib/vasilhamePatio";
import { withNomeProdutoVasilhame } from "@transbordo/lib/produtoNomeVasilhame";
import {
  listAjustesManuais,
  formatAjusteDateTime,
} from "@transbordo/lib/estoqueAjusteManual";
import { enviarVasilhameParaFiltracao } from "@transbordo/lib/filtracao";

const formatDate = (d) => {
  if (!d) return "—";
  if (d instanceof Date) {
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("pt-BR");
  }
  const raw = String(d);
  const date = raw.includes("T")
    ? new Date(raw)
    : new Date(`${raw.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString("pt-BR");
};

  function InfoItem({ label, value, highlight }) {
    return (
      <div className="space-y-0.5">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`text-sm font-medium ${highlight || "text-foreground"}`}>{value || "—"}</p>
      </div>
    );
  }
  
  function Section({ title, children }) {
    return (
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-primary border-l-2 border-primary pl-2">
          {title}
        </h3>
        <div className="grid grid-cols-3 gap-4 pl-2">{children}</div>
      </div>
    );
  }
  
  export default function VasilhameViewDialog({
    open,
    onClose,
    vasilhame,
    saidas: saidasProp,
    transbordos = [],
  }) {
    const { toast } = useToast();
    /** Carrega o módulo de PDF sob demanda (jsPDF fora do bundle da tela) e gera o relatório. */
    const runPdf = async (load, generate) => {
      try {
        generate(await load());
      } catch (err) {
        toast({
          title: "Erro ao gerar PDF",
          description: err?.message || "Tente novamente.",
          variant: "destructive",
        });
      }
    };
    const [fetchedSaidas, setFetchedSaidas] = useState([]);
    const [loadingSaidas, setLoadingSaidas] = useState(false);
    const [ajustes, setAjustes] = useState([]);
    const [filtracaoStatus, setFiltracaoStatus] = useState("idle"); // idle|checking|absent|present
    const [sendingFiltracao, setSendingFiltracao] = useState(false);
    const saidas = Array.isArray(saidasProp) ? saidasProp : fetchedSaidas;

    const isUnitario = Boolean(
      vasilhame &&
      (isDestinoEmbalagemUnitaria(vasilhame.tipo) || isVasilhameLegadoEmbalado(vasilhame.tipo))
    );
    const isTipoVasilhame = (vasilhame?.tipo || "") === "Vasilhame";
    const isFracionado = Boolean(
      vasilhame && resolveFracionadoFromTransbordos(vasilhame, transbordos)
    );

    useEffect(() => {
      if (Array.isArray(saidasProp)) return undefined;
      if (!open || !vasilhame?.id || !isUnitario) {
        setFetchedSaidas([]);
        setLoadingSaidas(false);
        return undefined;
      }
      let cancelled = false;
      setLoadingSaidas(true);
      entities.saidas
        .list("-created_date")
        .then((list) => {
          if (!cancelled) setFetchedSaidas(list || []);
        })
        .catch(() => {
          if (!cancelled) setFetchedSaidas([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingSaidas(false);
        });
      return () => {
        cancelled = true;
      };
    }, [open, vasilhame?.id, isUnitario, saidasProp]);

    useEffect(() => {
      if (!open || !vasilhame?.id) {
        setAjustes([]);
        return undefined;
      }
      let cancelled = false;
      listAjustesManuais({ vasilhameId: vasilhame.id, limit: 100 })
        .then((rows) => {
          if (!cancelled) setAjustes(rows || []);
        })
        .catch(() => {
          if (!cancelled) setAjustes([]);
        });
      return () => {
        cancelled = true;
      };
    }, [open, vasilhame?.id]);

    useEffect(() => {
      if (!open || !vasilhame?.id || !isTipoVasilhame) {
        setFiltracaoStatus("idle");
        return undefined;
      }
      let cancelled = false;
      setFiltracaoStatus("checking");
      entities.filtracoes
        .filter({ vasilhame_id: vasilhame.id })
        .then((rows) => {
          if (cancelled) return;
          setFiltracaoStatus(rows?.length > 0 ? "present" : "absent");
        })
        .catch(() => {
          if (!cancelled) setFiltracaoStatus("absent");
        });
      return () => {
        cancelled = true;
      };
    }, [open, vasilhame?.id, isTipoVasilhame]);

    const handleEnviarFiltracao = async () => {
      if (!vasilhame?.id || sendingFiltracao) return;
      setSendingFiltracao(true);
      try {
        const result = await enviarVasilhameParaFiltracao(entities, {
          ...vasilhame,
          fracionado: isFracionado,
        });
        if (result.status === "created") {
          setFiltracaoStatus("present");
          toast({
            title: "Enviado para Filtração",
            description: `Tanque ${vasilhame.placa || vasilhame.codigo || ""} disponível na tela de Filtração para lançar resultados.`,
          });
        } else if (result.status === "already_exists") {
          setFiltracaoStatus("present");
          toast({
            title: "Já na Filtração",
            description: "Este tanque já possui registro na tela de Filtração.",
          });
        } else if (result.status === "fracionado") {
          toast({
            title: "Tanque fracionado",
            description:
              "Complete o vasilhame (remova a tag Fracionado) antes de enviar para Filtração.",
            variant: "destructive",
          });
        } else if (result.status === "tipo_invalido") {
          toast({
            title: "Tipo não elegível",
            description: "Apenas embalagens do tipo Vasilhame entram na Filtração.",
            variant: "destructive",
          });
        } else if (result.status === "cabecalho_validacao") {
          toast({
            title: "Tanque não elegível",
            description:
              "Este registro é um cabeçalho de validação e não entra na Filtração.",
            variant: "destructive",
          });
        } else {
          toast({
            title: "Não foi possível enviar",
            description: "Verifique o registro do tanque e tente novamente.",
            variant: "destructive",
          });
        }
      } catch (err) {
        console.error("[Transbordo] Falha ao enviar vasilhame para filtração:", err);
        toast({
          title: "Erro ao enviar",
          description: "Não foi possível criar o registro de filtração.",
          variant: "destructive",
        });
      } finally {
        setSendingFiltracao(false);
      }
    };

    const display = useMemo(() => {
      if (!vasilhame) return null;
      const nomeTela = withNomeProdutoVasilhame(vasilhame);
      const destinosPatch = repairVolumeFromDestinosPatch(nomeTela, transbordos);
      const aligned = destinosPatch
        ? { ...nomeTela, ...destinosPatch }
        : nomeTela;
      const base = resolveVasilhameExpedidoDisplay(aligned, {
        linkedItems: collectConvencionalItemsForVasilhame(saidas, aligned.id),
        transbordos,
      });
      // Mesma fonte da grade: composição/OP prevalecem sobre volume persistido
      // corrompido (massa gravada como litros) — boleta e fiscal usam este payload.
      const metrics = resolveVasilhameDisplayMetrics(base, {
        transbordos,
        densidade: base.densidade,
      });
      const dens = parseDensidade(metrics.densidade || base.densidade);
      const isLiquidoGranel =
        !isDestinoEmbalagemUnitaria(base.tipo || vasilhame.tipo) &&
        !isVasilhameLegadoEmbalado(base.tipo || vasilhame.tipo);
      const pesoLiquido = metrics.massa;
      const composicao =
        isLiquidoGranel && dens > 0 && Array.isArray(base.composicao)
          ? alignComposicaoKgToDensidade(
              base.composicao,
              dens,
              metrics.volume
            )
          : base.composicao;
      const tara = Number(base.tara ?? vasilhame.tara) || 0;
      return {
        ...base,
        volume: metrics.volume,
        composicao,
        peso_liquido: pesoLiquido,
        peso_bruto: roundMass(tara + pesoLiquido),
        fracionado: resolveFracionadoFromTransbordos(base, transbordos),
      };
    }, [vasilhame, saidas, transbordos]);

    if (!vasilhame || !display) return null;
    const status = vasilhame.status || (vasilhame.data_saida ? "Expedido" : "No Pátio");
    const composicaoAtual = display.composicao || vasilhame.composicao || [];
    const loteDominante =
      loteExibidoDoVasilhame(display) ||
      loteExibidoDoVasilhame(vasilhame) ||
      "—";
    const composicaoAgg = aggregateComposicaoByLote(composicaoAtual).filter(
      (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
    );
    const historico = composicaoAtual.filter(
      (c) =>
        (c.quantidade_l || 0) > 0 &&
        (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
    );
    const exitRows = isUnitario ? listTbVasilhameExitHistory(vasilhame, saidas) : [];
    const exitStatusLabel = {
      fiscal: "Fiscal",
      patio: "Pátio",
      pending: "Aguardando",
      cancelled: "Cancelado",
    };
    const exitStatusClass = {
      fiscal: "bg-green-100 text-green-700",
      patio: "bg-blue-100 text-blue-700",
      pending: "bg-amber-100 text-amber-800",
      cancelled: "bg-muted text-muted-foreground",
    };
  
    return (
      <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Detalhe do Vasilhame</DialogTitle>
          </DialogHeader>
  
          {/* Top Info Strip */}
          <div className="grid grid-cols-3 gap-4 rounded-lg bg-primary/10 p-4">
            <InfoItem label="Nº PLACA" value={vasilhame.placa} highlight="text-foreground text-lg font-bold" />
            <InfoItem label="Nº BARRIL" value={vasilhame.barril} highlight="text-foreground text-lg font-bold" />
            <InfoItem label="ID REGISTRO" value={vasilhame.codigo} highlight="text-primary text-lg font-bold" />
          </div>
  
          <div className="space-y-6">
            <Section title="DADOS DA OP">
              <InfoItem
                label="Nº OP"
                value={resolveVasilhameNumeroOp(vasilhame, transbordos) || null}
              />
              <InfoItem label="Lote (maior volume)" value={loteDominante} />
              <InfoItem label="Produto" value={display.produto_nome} />
              <InfoItem label="Cliente" value={vasilhame.cliente_nome} />
              <div className="space-y-0.5">
                <p className="text-xs text-muted-foreground">Status</p>
                <span
                  className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
                    status === "No Pátio" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"
                  }`}
                >
                  {status}
                </span>
              </div>
              <InfoItem label="Data Saída" value={formatDate(vasilhame.data_saida)} />
            </Section>
  
            <Section title="DADOS DA EMBALAGEM">
              <InfoItem label="Tipo" value={vasilhame.tipo} />
              <div className="space-y-0.5">
                <p className="text-xs text-muted-foreground">Volume (L)</p>
                <p className="text-sm font-medium text-primary font-bold inline-flex items-center gap-2 flex-wrap">
                  <span>{formatVolume(display.volume, { empty: "—" })}</span>
                  {resolveFracionadoFromTransbordos(display, transbordos) && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-blue-800">
                      Fracionado
                    </span>
                  )}
                </p>
              </div>
              <InfoItem label="Tara (kg)" value={formatMass(vasilhame.tara, { empty: "—" })} />
              <InfoItem label="Peso Líquido (kg)" value={formatMass(display.peso_liquido, { empty: "—" })} highlight="text-green-600 font-bold" />
              <InfoItem label="Peso Bruto (kg)" value={formatMass(display.peso_bruto, { empty: "—" })} highlight="text-foreground font-bold" />
              <InfoItem label="Menor Teste" value={formatDate(vasilhame.menor_teste)} />
            </Section>
  
            <Section title="LOGÍSTICA">
              <InfoItem label="Lacres" value={vasilhame.lacres} />
              <InfoItem label="Eslinga" value={vasilhame.eslinga} />
              <InfoItem label="GPS" value={vasilhame.gps} />
              <InfoItem label="Responsável" value={vasilhame.responsavel} />
              <div className="col-span-3 space-y-0.5">
                <p className="text-xs text-muted-foreground">Observação</p>
                <p className="text-sm font-medium text-foreground whitespace-pre-wrap">
                  {String(vasilhame.observacao || "").trim() || "—"}
                </p>
              </div>
            </Section>
  
            {composicaoAgg.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-primary border-l-2 border-primary pl-2">
                  COMPOSIÇÃO POR LOTE
                </h3>
                <div className="pl-2">
                  <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
                    <thead>
                      <tr className="bg-muted/40 text-xs text-muted-foreground uppercase">
                        <th className="px-4 py-2 text-left font-medium">Lote</th>
                        <th className="px-4 py-2 text-right font-medium">Volume (L)</th>
                        <th className="px-4 py-2 text-right font-medium">Massa (kg)</th>
                        <th className="px-4 py-2 text-left font-medium">Data de Envase</th>
                      </tr>
                    </thead>
                    <tbody>
                      {composicaoAgg.map((c, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="px-4 py-2 font-medium text-foreground">
                            {c.lote || "—"}
                            {i === 0 && composicaoAgg.length > 1 && (
                              <span className="ml-2 text-xs text-primary font-medium">
                                (maior volume)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right text-foreground/80">
                            {formatVolume(c.quantidade_l, { empty: "—" })}
                          </td>
                          <td className="px-4 py-2 text-right text-foreground/80">
                            {formatMass(c.quantidade_kg, { empty: "—" })}
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">
                            {formatDate(getLoteEnvaseDate(c))}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t-2 border-border bg-muted/40">
                        <td className="px-4 py-2 font-bold text-foreground">Total</td>
                        <td className="px-4 py-2 text-right font-bold text-primary">
                          {formatVolume(
                            composicaoAgg.reduce((s, c) => s + (c.quantidade_l || 0), 0),
                            { empty: "—" }
                          )}
                        </td>
                        <td className="px-4 py-2 text-right font-bold text-green-600">
                          {formatMass(
                            composicaoAgg.reduce((s, c) => s + (c.quantidade_kg || 0), 0),
                            { empty: "—" }
                          )}
                        </td>
                        <td className="px-4 py-2" />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {ajustes.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-primary border-l-2 border-primary pl-2">
                  AJUSTES MANUAIS
                </h3>
                <div className="pl-2">
                  <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
                    <thead>
                      <tr className="bg-muted/40 text-xs text-muted-foreground uppercase">
                        <th className="px-4 py-2 text-left font-medium">Data/Hora</th>
                        <th className="px-4 py-2 text-left font-medium">Tipo</th>
                        <th className="px-4 py-2 text-right font-medium">Volume (L)</th>
                        <th className="px-4 py-2 text-left font-medium">Usuário</th>
                        <th className="px-4 py-2 text-left font-medium">Justificativa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ajustes.map((a) => {
                        const isUp = a.tipo_ajuste === "aumentar";
                        const vol = Number(a.volume_l);
                        const volAbs = Number.isFinite(vol)
                          ? Math.abs(vol)
                          : Math.abs(Number(a.quantidade_signed) || 0);
                        return (
                          <tr key={a.id} className="border-t border-border">
                            <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">
                              {formatAjusteDateTime(a.created_at)}
                            </td>
                            <td className="px-4 py-2">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  isUp
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-red-50 text-red-700"
                                }`}
                              >
                                {isUp ? "Entrada (+)" : "Saída (−)"}
                              </span>
                            </td>
                            <td
                              className={`px-4 py-2 text-right tabular-nums ${
                                isUp ? "text-emerald-700" : "text-red-700"
                              }`}
                            >
                              {`${isUp ? "+" : "−"}${formatVolume(volAbs, {
                                empty: "—",
                              })}`}
                            </td>
                            <td className="px-4 py-2 text-muted-foreground">
                              {a.usuario_nome || "—"}
                            </td>
                            <td className="px-4 py-2 text-muted-foreground">
                              {a.justificativa || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {historico.length > 1 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-primary border-l-2 border-primary pl-2">
                  HISTÓRICO DE ENVASES / LOTES
                </h3>
                <div className="pl-2">
                  <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
                    <thead>
                      <tr className="bg-muted/40 text-xs text-muted-foreground uppercase">
                        <th className="px-4 py-2 text-left font-medium">Lote</th>
                        <th className="px-4 py-2 text-right font-medium">Volume (L)</th>
                        <th className="px-4 py-2 text-right font-medium">Massa (kg)</th>
                        <th className="px-4 py-2 text-left font-medium">Transbordo</th>
                        <th className="px-4 py-2 text-left font-medium">Data</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historico.map((c, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="px-4 py-2 font-medium text-foreground">
                            {c.lote || "—"}
                          </td>
                          <td className="px-4 py-2 text-right text-foreground/80">
                            {formatVolume(c.quantidade_l, { empty: "—" })}
                          </td>
                          <td className="px-4 py-2 text-right text-foreground/80">
                            {formatMass(c.quantidade_kg, { empty: "—" })}
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">
                            {c.transbordo_codigo || "—"}
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">
                            {c.data ? formatDate(c.data) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {isUnitario && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-primary border-l-2 border-primary pl-2">
                  HISTÓRICO DE SAÍDA
                </h3>
                <p className="pl-2 text-xs text-muted-foreground">
                  Embalagens (IBC, bombona ou tambor) já expedidas deste lote.
                </p>
                <div className="pl-2">
                  <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
                    <thead>
                      <tr className="bg-muted/40 text-xs text-muted-foreground uppercase">
                        <th className="px-4 py-2 text-left font-medium">Documento</th>
                        <th className="px-4 py-2 text-left font-medium">Data</th>
                        <th className="px-4 py-2 text-right font-medium">Qtd.</th>
                        <th className="px-4 py-2 text-right font-medium">Volume (L)</th>
                        <th className="px-4 py-2 text-left font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadingSaidas ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground text-xs">
                            Carregando...
                          </td>
                        </tr>
                      ) : exitRows.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground text-xs">
                            Nenhuma saída registrada para estas embalagens.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {exitRows.map((row) => (
                            <tr key={row.key} className="border-t border-border">
                              <td className="px-4 py-2 font-medium text-foreground">
                                {row.codigo || "Saída de pátio"}
                              </td>
                              <td className="px-4 py-2 text-muted-foreground">
                                {row.date ? formatDate(row.date) : "—"}
                              </td>
                              <td className="px-4 py-2 text-right text-foreground">
                                {row.qty || "—"}
                              </td>
                              <td className="px-4 py-2 text-right text-foreground/80">
                                {formatVolume(row.volume, { empty: "—" })}
                              </td>
                              <td className="px-4 py-2">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                                    exitStatusClass[row.status] || "bg-muted"
                                  }`}
                                >
                                  {exitStatusLabel[row.status] || row.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                          <tr className="border-t-2 border-border bg-muted/40">
                            <td colSpan={2} className="px-4 py-2 font-bold text-foreground">
                              Total expedido
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-primary">
                              {exitRows.reduce((s, r) => s + (Number(r.qty) || 0), 0)}
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-primary">
                              {formatVolume(
                                exitRows.reduce((s, r) => s + (Number(r.volume) || 0), 0),
                                { empty: "—" }
                              )}
                            </td>
                            <td />
                          </tr>
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
  
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {isTipoVasilhame && (
                <Button
                  type="button"
                  variant={filtracaoStatus === "present" ? "outline" : "secondary"}
                  disabled={
                    sendingFiltracao ||
                    filtracaoStatus === "checking" ||
                    filtracaoStatus === "present" ||
                    isFracionado
                  }
                  title={
                    isFracionado
                      ? "Complete o vasilhame antes de enviar para Filtração"
                      : filtracaoStatus === "present"
                        ? "Este tanque já está na tela de Filtração"
                        : "Envia este tanque para a tela de Filtração (mesmo se o produto não estiver marcado como filtrado)"
                  }
                  onClick={handleEnviarFiltracao}
                >
                  {sendingFiltracao || filtracaoStatus === "checking" ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FlaskConical className="w-4 h-4" />
                  )}
                  {filtracaoStatus === "present"
                    ? "Já na Filtração"
                    : isFracionado
                      ? "Fracionado — não elegível"
                      : "Enviar para Filtração"}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="default" onClick={() =>
                  runPdf(
                    () => import("@transbordo/lib/pdfBoleta"),
                    (m) => m.generateBoletaPDF(display)
                  )
                }>
                <FileDown className="w-4 h-4" />
                Gerar Boleta
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  runPdf(
                    () => import("@transbordo/lib/pdfFiscal"),
                    (m) => m.generateRelatorioFiscalPDF(display)
                  )
                }
              >
                <FileText className="w-4 h-4" />
                Relatório Fiscal
              </Button>
              <Button type="button" variant="outline" onClick={onClose}>
                Fechar
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }