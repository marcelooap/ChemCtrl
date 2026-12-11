# AUDITORIA DE CARREGAMENTOS, SAÍDAS E BAIXAS DE TANQUES

**Data:** 11/12/2026 | **Abrangência:** 100% de `t_saidas` (**388 saídas / 1.488 itens**), 100% de `t_agendamentos_carregamento` (**366 registros**), 100% de `01_expedicao` (**72 registros**), 100% de `t_saida_leituras` (**439 registros**) e 100% das **65 Tankas** em `01_cadastro_tanka`.

---

## 1. REGRAS DE BAIXA EFETIVAMENTE IMPLEMENTADAS NO SISTEMA

A investigação do código-fonte e dos registros reais comprovou **regras distintas entre módulos e tipos de item**:

| Fluxo de Carregamento / Saída | Critério de Seleção da Origem | Regra de Distribuição entre Múltiplos Lotes | Onde Atualiza o Estoque |
|---|---|---|---|
| **Transbordo — Saída Convencional (Tanque/IBC)** (`saidaFiscal.js` + `estoqueSaldo.js:1859`) | `item.vasilhame_id` → `01_vasilhames.composicao` → `weightForEstoqueInVasilhame(v, transbordos, estoqueItem)` (tenta `estoque_id`, depois cadeia **FIFO de Tankas** `indexTankaFifoVasilhameShares`, depois **fallback por string `lote`**) | **Proporcional (pro-rata)** pela fração de cada origem na composição do vasilhame (`w = qtd_origem / total_vasilhame`), com **FIFO** quando a origem do vasilhame passou por uma Tanka | `saidaFiscal.js` chama `resolveEstoqueIdsFromSaidaConvencional` → `syncEstoqueSaldos()` (**parcialmente quebrado para Tankas**) |
| **Transbordo — Saída Embalado** (`SaidaForm.jsx`, `estoqueSaldo.js`) | `item.estoque_id` (ID direto do registro de `01_estoque_produtos`) | **Seleção individual por lote** (baixa direta no `estoque_id` na UOM de entrada, sem conversão por densidade) | `syncEstoqueSaldos([estoque_id])` (**mas `SaidaForm.jsx:332` ignora `01_estoque_ajuste` ao validar disponibilidade**) |
| **Transbordo — Baixa/Transbordo Parcial de Vasilhame no Pátio** (`vasilhameComposicao.js`) | `vasilhame_id` origem | **Proporcional (pro-rata)** preservando a razão entre fatias e ajustando resíduo de arredondamento na maior fatia | Atualiza `01_vasilhames.volume` e `composicao`; **saída direta no pátio sem `t_saidas` não sincroniza `01_estoque_produtos`** (ex.: `ALCOOL ANIDRO` `E604`) |
| **Industrialização — Expedição de PA (`ind_vasilhame` / `01_expedicao`)** | `vasilhame_id` → `01_vasilhames` (`origem_modulo='INDUSTRIALIZACAO'`) + `vasilhame_mutate_composicao` RPC (`082_01_vasilhames_unificacao.sql:495`) | **Proporcional (pro-rata)** nas fatias de `composicao` em retiradas parciais; baixa total marca `status = 'Expedido'` | `01_expedicao` + `01_vasilhames` (**não gera evento OUT no ledger de `01_transbordos` para Tankas compartilhadas** — causa de `TANKA 36` +12.844 L!) |
| **Industrialização — Retorno de MP (`ind_retorno_mp`)** | `estoque_id` (`01_estoque_produtos`, `origem='MATERIA_PRIMA'`) | **Seleção individual por lote** via `adjust_raw_material_stock` | Atualiza `01_estoque_produtos.saldo_final` diretamente |
| **Painel — Logística / Carregamentos** (`t_agendamentos_carregamento`) | `agendamento.saida_id → t_saidas.id` | Delega a baixa física/fiscal para o fluxo de `t_saidas` | 350 concluídos, 13 agendados, 3 cancelados — **0 concluídos sem `saida_id` e 0 órfãos** |

---

## 2. VERIFICAÇÃO INTEGRAL DE `t_saidas` (388 SAÍDAS / 1.488 ITENS)

| Tipo de Item em `t_saidas.itens` | Quantidade de Itens | Status das Saídas |
|---|---:|---|
| `convencional` | **1.104** | 381 `enviado_fiscal`, 4 `cancelado`, 3 `aguardando` |
| `embalado` | **194** | — |
| `ind_vasilhame` | **173** | — |
| `ind_retorno_mp` | **17** | — |
| **TOTAL** | **1.488** | **388 saídas** |

### 2.1. Anomalias Graves Encontradas nas Saídas e Baixas

#### A. 4 Vasilhames Expedidos em DUAS Saídas `enviado_fiscal` Distintas (`AUD-CRIT-08`)

| `vasilhame_id` | Placa / Lote | Produto | Peso / Vol | Saída 1 (`enviado_fiscal`) | Saída 2 (`enviado_fiscal`) | Evidência de Erro |
|---|---|---|---:|---|---|---|
| `a592d47e-...` | `OEGU921162` | `REPCLEAN` | 5.350 kg | **`S027`** (`2026-10-14`) | **`S288`** (`2026-11-19`) | Vasilhame foi criado em `2026-11-13` via `T390` — **`S027` é 30 dias anterior à existência do tanque!** |
| `27d37db9-...` | `OS-2045-26` | `REPCLEAN` | 5.350 kg | **`S027`** (`2026-10-14`) | **`30997d81-...`** | Dupla expedição fiscal do mesmo `vasilhame_id` |
| `d9b021ff-...` | `OS-1986-26` | `REPCLEAN` | 5.350 kg | **`S027`** (`2026-10-14`) | **`c5a84a54-...`** | Dupla expedição fiscal do mesmo `vasilhame_id` |
| `fa0ffae4-...` | `13062-3` / `OS-2023-26` | `IDOS 143 AGA` | 1.605 kg | **`S354`** | **`24a4319f-...`** (`S020`) | Reconhecido no comentário de `estoqueSaldo.js:1875` (`remainingByVas` mitiga no cálculo de saldo, mas relatórios fiscais/volume contam 2×) |

#### B. Saída Cancelada com Flag Fiscal Ativa e Vasilhames Mantidos `Expedido` (`AUD-HIGH-01`)
- **Registro:** `t_saidas.id = 7a7c1b6b-...`, `codigo_saida = 'S307'`, produto **`METANOL`**, data `2026-11-24`.
- **Estado no banco:** `status = 'cancelado'`, **porém `enviado_ao_fiscal = true`**!
- **Efeito colateral em cadeia:** Os 3 vasilhames (`id_registro` **`1373`**, **`1374`**, **`1378`**) permaneceram `Expedido`. No dia seguinte (`2026-11-25`), a operação registrou uma reentrada (`E691`) dos mesmos tanques, o que originou os registros **`1493`, `1494`, `1495`** com **composição 2× duplicada** (`T424` + `E691` → `10.000 L` / `3.000 L`, `AUD-CRIT-06`)!

#### C. 4 Itens em Saídas `enviado_fiscal` com `vasilhame_id` Órfão (`AUD-HIGH-02`)
- `vasilhame_id = 183a9b16-...`: aparece em **3 itens** (`lote = 3734679`, `1.515 kg` cada = `4.545 kg`).
- `vasilhame_id = da6c3c06-...`: aparece em **1 item** (`lote = 2026-PARA-000221`, `3.960 kg`).
- Como `calcSaidasConvencional` (`estoqueSaldo.js:1888`) executa `const v = vasilhameById.get(item.vasilhame_id); if (!v) continue;`, esses **8.505 kg** expedidos **são silenciosamente ignorados** no recálculo de saldo!

#### D. Baixa no Banco por Saída Ainda `aguardando` (ou dessincronização inversa)
- Em **`PROSOLV EB 7156`**, `E683` (`id=824`) consta com `saldo_final = 15.340 kg` no banco enquanto o saldo físico (`Pátio 56.650 + Tanka 26.070,7 = 82.720,7 kg`), o balanço independente (`82.720 kg`) e `computeEstoqueSaldo` (`82.720 kg`) concordam que o saldo real de `E683` é **`20.490 kg`** (diferença exata de **`-5.150 kg`** — coincidente com tanque pendente `aguardando`).

#### E. Saída Direta no Pátio sem `t_saidas` Fiscal
- Em **`ALCOOL ANIDRO`**, `E604` (`id=666`): 2 vasilhames de `5.000 L` (`10.000 L`) foram marcados como `Expedido` no pátio sem registro fiscal em `t_saidas`. `computeEstoqueSaldo` baixou corretamente para `0 L`, mas `01_estoque_produtos.saldo_final` permaneceu em **`10.000 L`** no banco.

---

## 3. AUDITORIA DO BALANÇO FÍSICO DAS 65 TANKAS (`01_cadastro_tanka`)

Reconstruímos `IN − OUT` sobre todos os **605 registros** de `01_transbordos` para as **65 Tankas** cadastradas e comparamos com a capacidade nominal:

| Tanka | Código / Identificador | Produto Atual | Capacidade Física | Total `IN` (`01_transbordos`) | Total `OUT` (`01_transbordos`) | Saldo Líquido (`IN − OUT`) | Excesso sobre Capacidade | Diagnóstico |
|---|---|---|---:|---:|---:|---:|---:|---|
| **TANKA 34** | `ITKU 260058-4` | `REPCLEAN` | 25.000 L | 295.111,55 L | 267.549,77 L | **27.561,79 L** | **+2.561,79 L** | **ALTA (`AUD-HIGH-03`)** — Acúmulo de diferenças de densidade/volume ou saída não debitada no ledger `01_transbordos`; agravado pelo zeramento indevido de `E813`/`E814` no banco |
| **TANKA 36** | `ITKU 260062-4` | `SISBRAX ACE 75` | 26.000 L | 38.844,00 L | 0,00 L | **38.844,00 L** | **+12.844,00 L** | **ALTA (`AUD-HIGH-03`)** — Recebeu entradas registradas em `01_transbordos`, porém suas expedições ocorreram via `01_expedicao` (Industrialização), que não registra `OUT` em `01_transbordos` |
| **TANKA 38** | — | `ÁCIDO ACÉTICO GLACIAL` **E** `SISBRAX ACE 75` | — | — | — | **2 registros `No Pátio`** (`19.422 L` + `9.703 L`) | Duplicidade | **CRÍTICA (`AUD-CRIT-07`)** — Dois produtos diferentes ativos simultaneamente no mesmo equipamento em `01_vasilhames` |
| **TANKA 41** | — | `ÁCIDO ACÉTICO GLACIAL` (`0 L`) **E** `SISBRAX ACE 75` (`25.000 L`) | — | — | — | **2 registros `No Pátio`** | Duplicidade | **CRÍTICA (`AUD-CRIT-07`)** — Registro anterior zerado (`id_registro 1720`) não foi encerrado/expedido |
| **Demais 61 Tankas** | — | Diversos | — | — | — | Dentro da capacidade | `0` | **APROVADO** |

---

## 4. AVALIAÇÃO DOS CENÁRIOS OBRIGATÓRIOS DE CARREGAMENTO (SEÇÃO 8.3)

| Cenário Investigado | Comportamento Real Encontrado | Veredito |
|---|---|---|
| **Saídas parciais de tanques** | Aplicam redução pro-rata em `composicao` (quando via fluxo oficial), mas edição manual no cabeçalho da Industrialização desvincula `volume` de `composicao` (`14928-8`: `355 L` vs `5.000 L`) | **PARCIAL / COM FALHA** |
| **Saídas totais de tanques** | Funcionam corretamente quando `composicao[].estoque_id` aponta diretamente para `01_estoque_produtos` e passa por `saidaFiscal.js`; falham na atualização do banco quando há Tanka no meio (`+76 t` em `METANOL`) ou quando expedido direto no pátio (`ALCOOL ANIDRO`) | **FALHA NA PERSISTÊNCIA DO BANCO** |
| **Tanques com 2 lotes** | `weightForEstoqueInVasilhame` calcula peso proporcional correto se ambos têm `estoque_id` válido; falha quando composição está duplicada (2×) ou `estoque_id = NULL` + lote manual | **CONDICIONAL** |
| **Tanques com 3+ lotes** | Casos reais (`1173` `29553-3`, `1277` `14012-5`, `599` `25453-8`) perdem os IDs de origem (`TANKA UUID` ou `NULL`), deixando a baixa inteiramente dependente da heurística FIFO em memória | **CRÍTICO** |
| **Tanques com alteração prévia de lote** | 337 vasilhames com `lote_manual = true` já foram expedidos; quando `estoque_id` é válido a baixa encontra a origem, mas quando `estoque_id` é `NULL` ou `TANKA UUID` (caso `30072-3`), a renomeação quebra o casamento por lote | **CRÍTICO** |
| **Tanques abastecidos por diferentes origens com mesmo nº de lote** | Existem **115 lotes compartilhados** em `01_estoque_produtos`; se `estoque_id` não estiver gravado, a busca por `lote` pode atingir outra entrada do mesmo produto (ou outro produto entre os 25 compartilhados) | **RISCO CRÍTICO** |
