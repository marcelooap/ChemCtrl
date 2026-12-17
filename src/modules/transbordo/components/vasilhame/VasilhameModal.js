import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Textarea } from "@shared/components/ui/textarea";
import { Label } from "@shared/components/ui/label";
import { Switch } from "@shared/components/ui/switch";
import { AlertCircle } from "lucide-react";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import DateInputBr from "@shared/components/ui/DateInputBr";
import { formatMass, parseDensidade, roundVolume } from "@transbordo/lib/format";
import {
  aggregateComposicaoByLote,
  LOTE_APORTE_ANTERIOR
} from "@transbordo/lib/vasilhameComposicao";
import { matchProdutoCliente } from "@transbordo/lib/cadastroProdutosCentral";
import {
  resolveNomeProdutoVasilhame,
  vasilhameVeioDeTransbordoConvencional
} from "@transbordo/lib/produtoNomeVasilhame";
import {
  findTanqueNoPatioDuplicado,
  VASILHAME_EM_ESTOQUE_MSG
} from "@transbordo/lib/vasilhameComposicao";
const emptyToNull = (v) => v === "" || v == null ? null : v;
const INPUT_EDITABLE = "bg-card";
const DATE_INPUT_EDITABLE = "[&>input:first-child]:bg-card";
const INPUT_LOCKED = "bg-muted/40 font-medium";
const TIPOS = ["Contentor", "Vasilhame", "Tambor", "Bombona", "IBC", "One Way"];
const EDITABLE_WHEN_VASILHAME = /* @__PURE__ */ new Set([
  "placa",
  "barril",
  "lote",
  "volume",
  "lacres",
  "tara",
  "eslinga",
  "gps",
  "menor_teste",
  "densidade"
]);
function lotesEditaveisFromVasilhame(vasilhame) {
  return aggregateComposicaoByLote(vasilhame?.composicao || []).filter(
    (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR && roundVolume(c.quantidade_l || 0) > 0
  ).map((c, i) => ({
    key: `${c.lote || ""}::${i}`,
    loteOriginal: c.lote || "",
    lote: c.lote || "",
    volume: c.quantidade_l
  }));
}
function produtoTemDensidade(produto) {
  if (!produto) return false;
  if (produto.densidade_tabelada) {
    const d2 = parseDensidade(produto.densidade);
    return d2 > 0;
  }
  const d = parseDensidade(produto.densidade);
  return d > 0 && String(produto.densidade || "").trim() !== "-";
}
function VasilhameModal({
  open,
  onClose,
  onSave,
  editingVasilhame,
  readOnly,
  clientes,
  produtos,
  loteDatas = null,
  vasilhames = []
}) {
  const [numeroOp, setNumeroOp] = useState("Manual");
  const [placa, setPlaca] = useState("");
  const [barril, setBarril] = useState("");
  const [tipo, setTipo] = useState("");
  const [clienteId, setClienteId] = useState("");
  const [clienteNome, setClienteNome] = useState("");
  const [produtoId, setProdutoId] = useState("");
  const [produtoNome, setProdutoNome] = useState("");
  const [produtoCodigo, setProdutoCodigo] = useState("");
  const [produtoDisplay, setProdutoDisplay] = useState("");
  const [densidade, setDensidade] = useState("");
  const [densidadeDoCadastro, setDensidadeDoCadastro] = useState(false);
  const [lote, setLote] = useState("");
  const [volume, setVolume] = useState("");
  const [lotesForm, setLotesForm] = useState([]);
  const [tara, setTara] = useState("");
  const [lacres, setLacres] = useState("");
  const [eslinga, setEslinga] = useState("");
  const [gps, setGps] = useState("");
  const [menorTeste, setMenorTeste] = useState("");
  const [dataFabricacao, setDataFabricacao] = useState("");
  const [dataValidade, setDataValidade] = useState("");
  const [dataSaida, setDataSaida] = useState("");
  const [responsavel, setResponsavel] = useState("");
  const [fracionado, setFracionado] = useState(false);
  const [observacao, setObservacao] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const initializedKeyRef = useRef(null);
  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      return;
    }
    const initKey = editingVasilhame?.id ? `edit:${editingVasilhame.id}` : "new";
    if (initializedKeyRef.current === initKey) return;
    initializedKeyRef.current = initKey;
    if (editingVasilhame) {
      const prod = (produtos || []).find(
        (p) => p.id === editingVasilhame.produto_id || p.codigo && p.codigo === editingVasilhame.produto_codigo
      );
      const fromCadastro = produtoTemDensidade(prod);
      setNumeroOp(editingVasilhame.numero_op || "Manual");
      setPlaca(editingVasilhame.placa || "");
      setBarril(editingVasilhame.barril || "");
      setTipo(editingVasilhame.tipo || "");
      setClienteId(editingVasilhame.cliente_id || "");
      setClienteNome(editingVasilhame.cliente_nome || "");
      setProdutoId(editingVasilhame.produto_id || "");
      const nomeTela = vasilhameVeioDeTransbordoConvencional(editingVasilhame) ? resolveNomeProdutoVasilhame(editingVasilhame) || editingVasilhame.produto_nome || "" : editingVasilhame.produto_nome || "";
      setProdutoNome(nomeTela);
      setProdutoCodigo(editingVasilhame.produto_codigo || "");
      setProdutoDisplay(
        editingVasilhame.produto_codigo && nomeTela ? `${editingVasilhame.produto_codigo} - ${nomeTela}` : nomeTela
      );
      setDensidadeDoCadastro(fromCadastro);
      setDensidade(
        fromCadastro ? prod.densidade || editingVasilhame.densidade || "" : editingVasilhame.densidade || ""
      );
      setLote(editingVasilhame.lote || "");
      const volHeader = Number(editingVasilhame.volume) || 0;
      const volComp = (editingVasilhame.composicao || []).reduce(
        (s, c) => s + (Number(c?.quantidade_l) || 0),
        0
      );
      setVolume(
        volHeader > 0 ? editingVasilhame.volume : volComp > 0 ? volComp : editingVasilhame.volume ?? ""
      );
      const linhas = lotesEditaveisFromVasilhame(editingVasilhame);
      setLotesForm(linhas.length > 1 ? linhas : []);
      setTara(editingVasilhame.tara ?? "");
      setLacres(editingVasilhame.lacres || "");
      setEslinga(editingVasilhame.eslinga || "");
      setGps(editingVasilhame.gps || "");
      setMenorTeste(String(editingVasilhame.menor_teste || "").slice(0, 10));
      setDataFabricacao(loteDatas?.data_fabricacao || "");
      setDataValidade(loteDatas?.data_validade || "");
      setDataSaida(String(editingVasilhame.data_saida || "").slice(0, 10));
      setResponsavel(editingVasilhame.responsavel || "");
      setFracionado(!!editingVasilhame.fracionado);
      setObservacao(editingVasilhame.observacao || "");
    } else {
      setNumeroOp("Manual");
      setPlaca("");
      setBarril("");
      setTipo("");
      setClienteId("");
      setClienteNome("");
      setProdutoId("");
      setProdutoNome("");
      setProdutoCodigo("");
      setProdutoDisplay("");
      setDensidade("");
      setDensidadeDoCadastro(false);
      setLote("");
      setVolume("");
      setLotesForm([]);
      setTara("");
      setLacres("");
      setEslinga("");
      setGps("");
      setMenorTeste("");
      setDataFabricacao("");
      setDataValidade("");
      setDataSaida("");
      setResponsavel("");
      setFracionado(false);
      setObservacao("");
    }
    setError("");
    setSaving(false);
  }, [editingVasilhame, open, produtos]);
  useEffect(() => {
    if (!open || !editingVasilhame) return;
    if (loteDatas?.data_fabricacao) {
      setDataFabricacao((prev) => prev || loteDatas.data_fabricacao);
    }
    if (loteDatas?.data_validade) {
      setDataValidade((prev) => prev || loteDatas.data_validade);
    }
  }, [
    open,
    editingVasilhame,
    loteDatas?.data_fabricacao,
    loteDatas?.data_validade
  ]);
  const clientesComProdutos = produtos.filter((p) => p.cliente_nome).reduce((acc, p) => {
    if (!acc.find((c) => c.nome === p.cliente_nome)) {
      const matched = clientes.find(
        (c) => c.nome.toLowerCase() === p.cliente_nome.toLowerCase()
      );
      acc.push({ id: matched?.id || p.cliente_id || "", nome: p.cliente_nome });
    }
    return acc;
  }, []);
  const hasClienteVinculado = Boolean(
    String(clienteId || "").trim() || String(clienteNome || "").trim()
  );
  const filteredProdutos = (() => {
    const list = (produtos || []).filter((p) => {
      if (!hasClienteVinculado) return true;
      return matchProdutoCliente(p, { clienteId, clienteNome });
    }).sort(
      (a, b) => `${a.codigo || ""} ${a.produto || ""}`.localeCompare(
        `${b.codigo || ""} ${b.produto || ""}`,
        "pt-BR"
      )
    );
    if (produtoId && !list.some((p) => String(p.id) === String(produtoId))) {
      return [
        {
          id: produtoId,
          codigo: produtoCodigo || "",
          produto: produtoNome || produtoDisplay || "",
          cliente_id: clienteId || null,
          cliente_nome: clienteNome,
          densidade
        },
        ...list
      ];
    }
    return list;
  })();
  const dens = parseDensidade(densidade);
  const isMultiLote = lotesForm.length > 1;
  const volumeLotes = isMultiLote ? lotesForm.reduce((s, l) => s + (parseFloat(l.volume) || 0), 0) : parseFloat(volume) || 0;
  const volumeForaDoForm = isMultiLote ? (editingVasilhame?.composicao || []).reduce((s, c) => {
    const key = String(c?.lote || "").trim();
    if (lotesForm.some((l) => l.loteOriginal === key)) return s;
    return s + (Number(c?.quantidade_l) || 0);
  }, 0) : 0;
  const vol = volumeLotes + volumeForaDoForm;
  const tar = parseFloat(tara) || 0;
  const pesoLiquido = vol * dens;
  const pesoBruto = tar + pesoLiquido;
  const isEditing = !!editingVasilhame && !readOnly;
  const isTipoVasilhame = (tipo || "") === "Vasilhame";
  const status = dataSaida ? "Expedido" : isEditing && String(editingVasilhame?.status || "") === "Expedido" ? "Expedido" : "No P\xE1tio";
  const canEditField = (field) => {
    if (readOnly) return false;
    if (!isEditing) return true;
    if (field === "lote" || field === "data_fabricacao" || field === "data_validade" || field === "observacao" || field === "produto") {
      return true;
    }
    return isTipoVasilhame && EDITABLE_WHEN_VASILHAME.has(field);
  };
  const densLockedByCadastro = !isEditing && densidadeDoCadastro;
  const densEditable = canEditField("densidade") && !densLockedByCadastro;
  const tipoEhTanque = !tipo || tipo === "Vasilhame" || tipo === "Contentor";
  const tanqueNoPatio = tipoEhTanque ? findTanqueNoPatioDuplicado(vasilhames, {
    placa,
    barril,
    excludeId: editingVasilhame?.id
  }) : null;
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (tanqueNoPatio) {
      setError(VASILHAME_EM_ESTOQUE_MSG);
      return;
    }
    if (!placa) {
      setError("N\xBA da Placa \xE9 obrigat\xF3rio.");
      return;
    }
    if (!produtoNome) {
      setError("Produto \xE9 obrigat\xF3rio.");
      return;
    }
    const jaExpedido = Boolean(dataSaida) || String(editingVasilhame?.status || "") === "Expedido";
    if (isMultiLote && lotesForm.some((l) => !(parseFloat(l.volume) > 0))) {
      if (!jaExpedido) {
        setError("Informe o volume de cada lote.");
        return;
      }
    }
    if ((!vol || vol <= 0) && !jaExpedido) {
      setError("Volume deve ser maior que zero.");
      return;
    }
    if (densEditable && dens <= 0) {
      setError("Informe a densidade do produto.");
      return;
    }
    if (dataFabricacao && dataValidade && dataValidade < dataFabricacao) {
      setError("A validade n\xE3o pode ser anterior \xE0 fabrica\xE7\xE3o.");
      return;
    }
    const headerOriginal = String(editingVasilhame?.lote || "").trim();
    const headerRow = isMultiLote ? lotesForm.find((l) => l.loteOriginal === headerOriginal) || lotesForm[0] : null;
    const loteSalvo = isMultiLote ? String(headerRow?.lote || "").trim() : String(lote || "").trim();
    setError("");
    setSaving(true);
    try {
      await onSave({
        numero_op: numeroOp,
        placa,
        barril: barril || null,
        tipo: tipo || null,
        produto_id: emptyToNull(produtoId),
        produto_nome: produtoNome,
        produto_codigo: produtoCodigo || null,
        cliente_id: emptyToNull(clienteId),
        cliente_nome: clienteNome || null,
        densidade: densidade ? String(densidade) : null,
        lote: loteSalvo || null,
        ...isMultiLote ? {
          lotes: lotesForm.map((l) => ({
            lote_original: l.loteOriginal,
            lote: String(l.lote || "").trim(),
            volume: parseFloat(l.volume) || 0
          }))
        } : {},
        volume: vol,
        tara: tar,
        peso_liquido: pesoLiquido,
        peso_bruto: pesoBruto,
        lacres: lacres || null,
        eslinga: eslinga || null,
        gps: gps || null,
        menor_teste: emptyToNull(menorTeste),
        data_fabricacao: emptyToNull(dataFabricacao),
        data_validade: emptyToNull(dataValidade),
        status,
        data_saida: emptyToNull(dataSaida),
        responsavel: responsavel || null,
        fracionado,
        observacao: String(observacao || "").trim() || null
      });
    } catch (err) {
      setError(err?.message?.replace(/^\[ChemFlow:[^\]]+\]\s*/, "") || "N\xE3o foi poss\xEDvel salvar o tanque.");
    } finally {
      setSaving(false);
    }
  };
  const title = readOnly ? "Visualizar Vasilhame" : editingVasilhame ? "Editar Vasilhame" : "Adicionar Tanque";
  const showField = (field) => {
    if (readOnly || !isEditing) return true;
    return canEditField(field);
  };
  const showPesosAuto = !isEditing || canEditField("densidade") || canEditField("tara");
  return /* @__PURE__ */ jsx(Dialog, { open, onOpenChange: (v) => !v && onClose(), children: /* @__PURE__ */ jsxs(
    DialogContent,
    {
      className: "max-w-2xl max-h-[90vh] overflow-y-auto",
      onOpenAutoFocus: (e) => e.preventDefault(),
      children: [
        /* @__PURE__ */ jsx(DialogHeader, { children: /* @__PURE__ */ jsx(DialogTitle, { children: title }) }),
        /* @__PURE__ */ jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [
          error && /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm", children: [
            /* @__PURE__ */ jsx(AlertCircle, { className: "w-4 h-4 flex-shrink-0" }),
            error
          ] }),
          (showField("cliente") || showField("produto")) && /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-2 gap-4", children: [
            showField("cliente") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Cliente *" }),
              /* @__PURE__ */ jsx(
                SearchableSelect,
                {
                  value: clienteNome,
                  onChange: (label, item) => {
                    setClienteNome(label);
                    setClienteId(item?.id || "");
                    setProdutoId("");
                    setProdutoNome("");
                    setProdutoCodigo("");
                    setProdutoDisplay("");
                    setDensidade("");
                    setDensidadeDoCadastro(false);
                  },
                  options: clientesComProdutos,
                  getOptionLabel: (c) => c.nome,
                  getOptionValue: (c) => c.id,
                  placeholder: "Selecione um cliente",
                  disabled: !canEditField("cliente"),
                  inputClassName: INPUT_EDITABLE
                }
              )
            ] }),
            showField("produto") && /* @__PURE__ */ jsxs("div", { className: `space-y-1.5 ${showField("cliente") ? "" : "col-span-2"}`, children: [
              /* @__PURE__ */ jsx(Label, { children: "Produto *" }),
              /* @__PURE__ */ jsx(
                SearchableSelect,
                {
                  typeToSearch: true,
                  value: produtoDisplay,
                  onChange: (label, item) => {
                    if (!item) {
                      if (isEditing) return;
                      setProdutoDisplay(label);
                      setProdutoId("");
                      setProdutoNome("");
                      setProdutoCodigo("");
                      setDensidade("");
                      setDensidadeDoCadastro(false);
                      return;
                    }
                    const nomeEscolhido = isEditing && vasilhameVeioDeTransbordoConvencional(editingVasilhame) ? resolveNomeProdutoVasilhame({
                      produto_codigo: item.codigo,
                      produto_nome: item.produto
                    }) || item.produto : item.produto;
                    setProdutoDisplay(
                      item.codigo ? `${item.codigo} - ${nomeEscolhido}` : nomeEscolhido || label
                    );
                    setProdutoId(item.id);
                    setProdutoNome(nomeEscolhido);
                    setProdutoCodigo(item.codigo || "");
                    if (isEditing) return;
                    const fromCadastro = produtoTemDensidade(item);
                    setDensidadeDoCadastro(fromCadastro);
                    setDensidade(fromCadastro ? item.densidade || "" : "");
                  },
                  options: filteredProdutos,
                  getOptionLabel: (p) => `${p.codigo || ""} - ${p.produto}`,
                  getOptionValue: (p) => p.id,
                  placeholder: hasClienteVinculado ? "Selecione um produto" : "Selecione um cliente primeiro",
                  disabled: !canEditField("produto") || !hasClienteVinculado,
                  inputClassName: INPUT_EDITABLE
                }
              ),
              isEditing && /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: "Vale s\xF3 para este tanque. A solicita\xE7\xE3o de sa\xEDda passa a filtrar por este produto." })
            ] })
          ] }),
          (showField("placa") || showField("barril")) && /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-2 gap-4", children: [
            showField("placa") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "N\xBA Placa *" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  value: placa,
                  onChange: (e) => setPlaca(e.target.value),
                  placeholder: "Ex: 25435-2",
                  disabled: !canEditField("placa"),
                  className: INPUT_EDITABLE
                }
              ),
              tanqueNoPatio ? /* @__PURE__ */ jsx("p", { className: "text-[11px] font-medium leading-tight text-red-600", children: VASILHAME_EM_ESTOQUE_MSG }) : null
            ] }),
            showField("barril") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "N\xBA Barril" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  value: barril,
                  onChange: (e) => setBarril(e.target.value),
                  placeholder: "N\xBA barril",
                  disabled: !canEditField("barril"),
                  className: INPUT_EDITABLE
                }
              ),
              tanqueNoPatio ? /* @__PURE__ */ jsx("p", { className: "text-[11px] font-medium leading-tight text-red-600", children: VASILHAME_EM_ESTOQUE_MSG }) : null
            ] })
          ] }),
          (() => {
            const linhasLote = isMultiLote ? lotesForm : [{ key: "single", lote, volume, single: true }];
            const loteRows = linhasLote.map((row, index) => /* @__PURE__ */ jsxs(
              "div",
              {
                className: `grid grid-cols-1 gap-4 sm:grid-cols-3 ${isMultiLote && index > 0 ? "mt-4 border-t border-border pt-4" : ""}`,
                children: [
                  /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
                    /* @__PURE__ */ jsx(Label, { children: "Lote" }),
                    /* @__PURE__ */ jsx(
                      Input,
                      {
                        value: row.lote,
                        onChange: (e) => {
                          const next = e.target.value;
                          if (row.single) {
                            setLote(next);
                            return;
                          }
                          setLotesForm(
                            (rows) => rows.map(
                              (item) => item.key === row.key ? { ...item, lote: next } : item
                            )
                          );
                        },
                        placeholder: "Ex: 16090930-25",
                        disabled: !canEditField("lote"),
                        className: INPUT_EDITABLE
                      }
                    )
                  ] }),
                  showField("volume") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
                    /* @__PURE__ */ jsx(Label, { children: "Volume (L) *" }),
                    /* @__PURE__ */ jsx(
                      NumberInputBr,
                      {
                        decimals: 0,
                        min: 0,
                        value: row.volume,
                        onChange: (v) => {
                          const next = v === "" ? "" : v;
                          if (row.single) {
                            setVolume(next);
                            return;
                          }
                          setLotesForm(
                            (rows) => rows.map(
                              (item) => item.key === row.key ? { ...item, volume: next } : item
                            )
                          );
                        },
                        placeholder: "0",
                        disabled: !canEditField("volume"),
                        className: INPUT_EDITABLE
                      }
                    ),
                    row.single && showField("fracionado") && /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2 pt-1", children: [
                      /* @__PURE__ */ jsx(
                        Switch,
                        {
                          checked: fracionado,
                          onCheckedChange: setFracionado,
                          disabled: !canEditField("fracionado"),
                          id: "vasilhame-fracionado"
                        }
                      ),
                      /* @__PURE__ */ jsx(
                        Label,
                        {
                          htmlFor: "vasilhame-fracionado",
                          className: `cursor-pointer ${!canEditField("fracionado") ? "pointer-events-none opacity-70" : ""}`,
                          children: "Fracionado"
                        }
                      )
                    ] })
                  ] }),
                  showField("densidade") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
                    /* @__PURE__ */ jsxs(Label, { children: [
                      "Densidade ",
                      densidadeDoCadastro ? "(Tabelada)" : densEditable ? "*" : ""
                    ] }),
                    /* @__PURE__ */ jsx(
                      NumberInputBr,
                      {
                        decimals: 3,
                        value: densidade,
                        onChange: (v) => {
                          setDensidade(v === "" ? "" : v);
                          if (isEditing && isTipoVasilhame) {
                            setDensidadeDoCadastro(false);
                          }
                        },
                        placeholder: densLockedByCadastro ? "Autom\xE1tico" : "Ex: 1,025",
                        disabled: !densEditable,
                        className: densEditable ? INPUT_EDITABLE : INPUT_LOCKED
                      }
                    ),
                    !isMultiLote && index === 0 && densEditable && produtoNome && /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: isEditing ? "Alterar a densidade recalcula o peso l\xEDquido automaticamente." : "Produto sem densidade cadastrada \u2014 informe manualmente." })
                  ] })
                ]
              },
              row.key
            ));
            if (!isMultiLote) {
              return /* @__PURE__ */ jsx("div", { className: "space-y-4", children: loteRows });
            }
            return /* @__PURE__ */ jsxs("section", { className: "overflow-hidden rounded-lg border border-border", children: [
              /* @__PURE__ */ jsx("div", { className: "border-b border-border bg-muted/40 px-4 py-2.5", children: /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "Composi\xE7\xE3o por Lote" }) }),
              /* @__PURE__ */ jsxs("div", { className: "bg-muted/20 p-4", children: [
                loteRows,
                densEditable && produtoNome && /* @__PURE__ */ jsx("p", { className: "mt-4 text-xs text-muted-foreground", children: "Alterar a densidade recalcula o peso l\xEDquido de todos os lotes." })
              ] })
            ] });
          })(),
          (showField("tara") || showPesosAuto) && /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-1 gap-4 sm:grid-cols-3", children: [
            showField("tara") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Tara (kg)" }),
              /* @__PURE__ */ jsx(
                NumberInputBr,
                {
                  decimals: 0,
                  min: 0,
                  value: tara,
                  onChange: (v) => setTara(v === "" ? "" : v),
                  placeholder: "0",
                  disabled: !canEditField("tara"),
                  className: INPUT_EDITABLE
                }
              )
            ] }),
            showPesosAuto && /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
                /* @__PURE__ */ jsx(Label, { children: "Peso L\xEDquido (kg) - auto" }),
                /* @__PURE__ */ jsx(Input, { value: formatMass(pesoLiquido), disabled: true, className: INPUT_LOCKED })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
                /* @__PURE__ */ jsx(Label, { children: "Peso Bruto (kg) - auto" }),
                /* @__PURE__ */ jsx(Input, { value: formatMass(pesoBruto), disabled: true, className: INPUT_LOCKED })
              ] })
            ] })
          ] }),
          (showField("gps") || showField("menor_teste") || showField("eslinga")) && /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-1 gap-4 sm:grid-cols-3", children: [
            showField("gps") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "GPS" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  value: gps,
                  onChange: (e) => setGps(e.target.value),
                  placeholder: "GPS",
                  disabled: !canEditField("gps"),
                  className: INPUT_EDITABLE
                }
              )
            ] }),
            showField("menor_teste") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Data Menor Teste" }),
              /* @__PURE__ */ jsx(
                DateInputBr,
                {
                  value: menorTeste,
                  onChange: setMenorTeste,
                  disabled: !canEditField("menor_teste"),
                  className: DATE_INPUT_EDITABLE
                }
              )
            ] }),
            showField("eslinga") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Eslinga" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  value: eslinga,
                  onChange: (e) => setEslinga(e.target.value),
                  placeholder: "Eslinga",
                  disabled: !canEditField("eslinga"),
                  className: INPUT_EDITABLE
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-1 gap-4 sm:grid-cols-2", children: [
            /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Fabrica\xE7\xE3o do lote" }),
              /* @__PURE__ */ jsx(
                DateInputBr,
                {
                  value: dataFabricacao,
                  onChange: setDataFabricacao,
                  disabled: !canEditField("data_fabricacao"),
                  className: DATE_INPUT_EDITABLE
                }
              )
            ] }),
            /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Validade do lote" }),
              /* @__PURE__ */ jsx(
                DateInputBr,
                {
                  value: dataValidade,
                  onChange: setDataValidade,
                  disabled: !canEditField("data_validade"),
                  className: DATE_INPUT_EDITABLE
                }
              )
            ] })
          ] }),
          (!editingVasilhame || showField("lacres") || showField("responsavel")) && /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-1 gap-4 sm:grid-cols-2", children: [
            !editingVasilhame && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Tipo" }),
              /* @__PURE__ */ jsx(
                SearchableSelect,
                {
                  value: tipo,
                  onChange: (label) => setTipo(label),
                  options: TIPOS.map((t) => ({ value: t, label: t })),
                  getOptionLabel: (o) => o.label,
                  getOptionValue: (o) => o.value,
                  placeholder: "Selecione...",
                  disabled: !canEditField("tipo"),
                  inputClassName: INPUT_EDITABLE
                }
              )
            ] }),
            showField("lacres") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Lacres" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  value: lacres,
                  onChange: (e) => setLacres(e.target.value),
                  placeholder: "N\xBA lacres",
                  disabled: !canEditField("lacres"),
                  className: INPUT_EDITABLE
                }
              )
            ] }),
            showField("responsavel") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Respons\xE1vel" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  value: responsavel,
                  onChange: (e) => setResponsavel(e.target.value),
                  placeholder: "Respons\xE1vel",
                  disabled: !canEditField("responsavel"),
                  className: INPUT_EDITABLE
                }
              )
            ] })
          ] }),
          showField("data_saida") && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
            /* @__PURE__ */ jsx(Label, { children: "Data de Sa\xEDda" }),
            /* @__PURE__ */ jsx(
              DateInputBr,
              {
                value: dataSaida,
                onChange: setDataSaida,
                disabled: !canEditField("data_saida"),
                className: DATE_INPUT_EDITABLE
              }
            ),
            /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: "Ao definir uma data, o status muda para 'Expedido'. Remova a data para reverter para 'No P\xE1tio'." })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
            /* @__PURE__ */ jsx(Label, { htmlFor: "vasilhame-observacao", children: "Observa\xE7\xE3o" }),
            /* @__PURE__ */ jsx(
              Textarea,
              {
                id: "vasilhame-observacao",
                value: observacao,
                onChange: (e) => setObservacao(e.target.value),
                placeholder: "Apontamentos sobre este vasilhame",
                disabled: !canEditField("observacao"),
                rows: 3,
                className: INPUT_EDITABLE
              }
            )
          ] }),
          !readOnly && /* @__PURE__ */ jsxs(DialogFooter, { children: [
            /* @__PURE__ */ jsx(Button, { type: "button", variant: "ghost", onClick: onClose, disabled: saving, children: "Cancelar" }),
            /* @__PURE__ */ jsx(
              Button,
              {
                type: "submit",
                className: "bg-primary hover:bg-primary/90",
                disabled: saving || Boolean(tanqueNoPatio),
                children: saving ? "Salvando..." : editingVasilhame ? "Salvar Altera\xE7\xF5es" : "Adicionar"
              }
            )
          ] })
        ] })
      ]
    }
  ) });
}
export {
  VasilhameModal as default
};
