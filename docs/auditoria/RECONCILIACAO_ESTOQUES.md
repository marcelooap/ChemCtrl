# RECONCILIAÇÃO INDEPENDENTE DE ESTOQUES — CHEMCTRL

**Data:** 11/12/2026 | **Abrangência:** **100% integral** de `01_estoque_produtos` (**963 registros**: 595 `ARMAZENAGEM` + 368 `MATERIA_PRIMA`), **100%** de `01_vasilhames` (1.986), **100%** de `01_transbordos` (605), **100%** de `t_saidas` (388 / 1.488 itens), **100%** de `01_estoque_ajuste` (12), **100%** de `t_estoque_bloqueios` (15), **100%** de `01_lista_producoes` (347) e **100%** de `ind_retornos_perdas` (66).

---

## 1. METODOLOGIA DE RECONCILIAÇÃO INDEPENDENTE

Para não validar o sistema usando apenas a própria função que gera os saldos, confrontamos **quatro fontes independentes**:

1. **Banco Persistido (`01_estoque_produtos.saldo_final`):** valor salvo na tabela unificada e lido diretamente por relatórios, dashboards e módulos externos.
2. **Motor de Runtime (`computeEstoqueSaldo` em `estoqueSaldo.js`):** avaliado em duas versões:
   - `HEAD` (`2ca300a`) com e sem `01_estoque_ajuste`;
   - Working Tree local (não commitado), destacando os 6 lotes impactados.
3. **Balanço de Massa Independente (`Entradas − Saídas Fiscais Deduplicadas`):** `SUM(saldo_inicial)` menos `SUM(saídas fiscais)` removendo vasilhames contados em duplicidade em `t_saidas`.
4. **Inventário Físico Reconstruído (`Embalado + Vasilhames No Pátio + Balanço IN−OUT de Tankas`):** soma direta do que está fisicamente alocado no pátio, em embalagens fechadas e no saldo líquido de `01_transbordos` por Tanka.

---

## 2. VERIFICAÇÃO DOS INVARIANTES ESTRUTURAIS DE `01_estoque_produtos`

| Verificação | Total Analisado | Aprovados | Divergentes | Status |
|---|---:|---:|---:|---|
| Saldos negativos (`saldo_final < 0` ou splits `< 0`) | 963 | 963 | **0** | APROVADO |
| `saldo_embalado + saldo_tanque + saldo_tanka == saldo_final` | 963 | 963 | **0** | APROVADO |
| `saldo_inicial - saldo_final == saldo_baixado` | 963 | 963 | **0** | APROVADO |
| `validacao = 'VALIDADO'` | 963 | 963 | **0** | APROVADO |
| Duplicidade de `legacy_estoque_id` | 963 | 963 | **0** | APROVADO |
| Integridade FK `produto_id` (quando não nulo) | 594 | 594 | **0** | APROVADO |
| Regra operacional `produto_id IS NULL` com `saldo_final <= 0` | 267 | 267 | **0** | **CONFORME À REGRA** |
| **`produto_id IS NULL` com `saldo_final > 0` (`MATERIA_PRIMA`)** | **102** | **0** | **102** | **INCONSISTÊNCIA ALTA** (`AUD-HIGH-05`) |
| **Consistência `saldo_final` (Banco) vs Motor (`computeEstoqueSaldo`)** | **595 (`ARMAZENAGEM`)** | **548** | **47** (42 na `HEAD`) | **INCONSISTÊNCIA CRÍTICA** (`AUD-CRIT-02`/`03`) |
| **Consistência split `embalado/tanque/tanka` (Banco vs Motor)** | **595 (`ARMAZENAGEM`)** | **493** | **102** | **INCONSISTÊNCIA CRÍTICA** (`AUD-CRIT-09`) |
| **Reconciliação `MATERIA_PRIMA` (`SI − OPs − Retornos/Perdas`)** | **368 (`MATERIA_PRIMA`)** | **346** | **22** | **INCONSISTÊNCIA ALTA** (`AUD-HIGH-06`) |

---

## 3. RECONCILIAÇÃO POR PRODUTO — `ARMAZENAGEM` (17 PRODUTOS COM DIVERGÊNCIA ENTRE BANCO, INTERFACE E FÍSICO)

> Dos **104 produtos ativos** em `ARMAZENAGEM`, **87 produtos (83,7%)** reconciliam com `0,00` de divergência entre banco e motor. Os **17 produtos divergentes** (responsáveis pelos **47 lotes divergentes**) estão detalhados abaixo com confronto das 4 fontes independentes.

| Produto | UOM | Saldo Geral Banco (`01_estoque_produtos`) | Saldo Motor UI (`Transbordo → Estoque`) | Balanço Independente (`SI − Saídas Dedup`) | Físico Reconstruído (`Emb + Pátio + Tanka`) | Saldo Bloqueado (`t_estoque_bloqueios`) | Saldo Disponível (UI − Bloq.) | Diferença (Banco − UI) | Resultado / Causa Raiz |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| **METANOL** | kg | **114.867,94** | **38.196,49** | **39.863,80** | **35.820,30** *(Pátio 577 + Tanka 35.243,3)* | 0,00 | 38.196,49 | **+76.671,45** | **CRÍTICO** — Ghost stock no banco em 6+ lotes via Tanka (`E677`, `E786`, `E514`, `E718`, `E632`, `E508`) |
| **SCAVENREP O2BS** | L | **113.667,85** | **73.591,90** | **69.849,30** | **62.415,30** *(Pátio 40.000 + Tanka 22.415,3; +Emb)* | 0,00 | 73.591,90 | **+40.075,95** | **CRÍTICO** — Ghost stock no banco (`E586` +26.200 L, `E763` +10.000 L) via saídas de Tanka |
| **PROSOLV SI 9081** | kg | **74.784,13** | **49.453,95** *(WT)* | **58.079,60** | **58.076,00** *(Pátio 54.500 + Tanka 3.576)* | 0,00 | 49.453,95 | **+25.330,18** | **CRÍTICO DUPLO** — Banco inflado (+16.704 kg sobre físico) **E** motor UI subestimando físico (-8.622 kg; `E809` agravado no WT) |
| **PROSOLV HS 8785** | kg | **644.812,60** | **623.743,45** | N/A *(misto Emb+Granel)* | **604.290,30** *(Emb 121.590 + Pátio 201.825 + Tanka 280.875,3)* | 39.479,50 *(`E266`)* | 584.263,95 | **+21.069,15** | **CRÍTICO** — Ghost stock no banco (`E310`, `E427`, `E679`, `E688`) + `E271` (`11.500,3 kg`) ilocalizável |
| **METILDIETANOLAMINA - IBC 1000 L** | kg | **29.998,00** | **14.999,00** | **14.999,00** *(c/ ajustes)* | **14.999,00** | 0,00 | 14.999,00 | **+14.999,00** | **CRÍTICO** — 4 ajustes manuais em `01_estoque_ajuste` (`E374`, `E373`, `E406`, `E375`) ignorados por `syncEstoqueSaldos`, `Painel/Estoque` e `SaidaForm` |
| **SISBRAX SCAVE O-39** | kg | **68.383,27** | **56.683,07** | **56.685,80** | **55.643,80** *(Pátio 4.082 + Tanka 51.561,8)* | 0,00 | 56.683,07 | **+11.700,20** | **CRÍTICO** — Ghost stock no banco (`E557`, `E428`) via Tanka |
| **ALCOOL ANIDRO** | L | **89.678,00** | **79.678,00** | **89.678,00** *(só fiscais)* | **79.678,00** *(Pátio 52.000 + Tanka 27.678)* | 0,00 | 79.678,00 | **+10.000,00** | **CRÍTICO** — `E604` (`id=666`): 2 tanques de 5.000 L marcados `Expedido` no pátio sem registro `t_saidas` fiscal |
| **REPCLEAN** | L | **112.586,00** | **104.000,00** | Distorcido *(-15.000 L por 3 saídas dup. `S027`)* | **~104.000 L** *(Tanka 34 acima da cap.: 27.561,79 L)* | 0,00 *(2 testes `E814`)* | 104.000,00 | **+8.586,00** *(líquido!)* | **CRÍTICO MASCARADO** — `+35.000 L` fantasma (`E711` +25k, `E758` +10k) mascarando **`-30.000 L` zerados indevidamente (`E813` + `E814` em TANKA 34/32)**! |
| **TRIETILENOGLICOL** | L | **90.354,37** | **83.640,37** | **80.530,10** | **80.256,70** | 0,00 | 83.640,37 | **+6.714,00** | **CRÍTICO** — `E782` (+5.000 L fantasma no banco) + `E441` (`si=1.714` vs `sConv=5.000`) |
| **PROSOLV EB 7156** | kg | **77.570,00** | **82.720,00** | **82.720,00** | **82.720,70** *(Pátio 56.650 + Tanka 26.070,7)* | 0,00 | 82.720,00 | **-5.150,00** | **CRÍTICO** — **Banco subestimado** em `-5.150 kg` (`E683/id=824`: DB `15.340` vs Físico/UI `20.490`) |
| **BACTIRAM 3000** | kg | **14.849,00** | **9.901,00** | **9.901,00** *(c/ ajustes)* | **9.901,00** | 0,00 | 9.901,00 | **+4.948,00** | **CRÍTICO** — Ajustes manuais (`E228/id=3` `-4.950`, `E228/id=1` `+1` duplicado 2× em 3 min) ignorados no banco |
| **BACTIREP THPS 75** | L | **8.429,00** | **8.000,00** | **8.000,00** *(c/ ajustes)* | **8.000,00** | 0,00 | 8.000,00 | **+429,00** | **CRÍTICO** — Ajustes manuais (`E486` `-286`, `E237` `-143`) ignorados por `syncEstoqueSaldos` |
| **DICLOROISOCIANURATO DE SODIO 60% BD 14 kg** | kg | **350,00** | **308,00** | **308,00** *(c/ ajuste)* | **308,00** | 0,00 | 308,00 | **+42,00** | **CRÍTICO** — Ajuste manual (`E621/id=694` `-42`) ignorado por `syncEstoqueSaldos` |
| **Outros 4 produtos (impacto Working Tree / ajustes residuais)** | kg/L | Divergente em `E232`, `E236`, `E305`, `E344`, `E810` | Divergente | Variável | Variável | — | — | Ver Seção 4 | **ALTA/MÉDIA** — Alterações locais não commitadas + lotes antigos de tanka |

> **Nota sobre Aplicabilidade:** Em produtos com estoque simultâneo em múltiplos locais (Embalado + Vasilhames No Pátio + Tankas), a coluna `Físico Reconstruído` soma apenas os três reservatórios físicos distintos sem dupla contagem. Os **87 demais produtos** de `ARMAZENAGEM` (totalizando 548 lotes) apresentaram `Banco == Motor UI` (`diff = 0,00`).

---

## 4. DETALHAMENTO DOS LOTES CRÍTICOS POR CATEGORIA DE CAUSA

### 4.1. Categoria A — 9 Lotes Divergentes Exclusivamente por `01_estoque_ajuste` (`diff_sem_ajuste === 0,00`)

| `id` (DB) | Código | Produto | Saldo Banco | Saldo UI (c/ Ajuste) | Delta `01_estoque_ajuste` | Comprovação (`diff_sem_ajuste`) |
|---:|---|---|---:|---:|---:|---:|
| 395 | `E374` | METILDIETANOLAMINA - IBC 1000 L | 9.000 | 0 | -9.000 | **0,00** |
| 394 | `E373` | METILDIETANOLAMINA - IBC 1000 L | 9.000 | 5.000 | -4.000 | **0,00** |
| 427 | `E406` | METILDIETANOLAMINA - IBC 1000 L | 1.000 | 0 | -1.000 | **0,00** |
| 396 | `E375` | METILDIETANOLAMINA - IBC 1000 L | 999 | 0 | -999 | **0,00** |
| 3 | `E228` | BACTIRAM 3000 | 4.950 | 0 | -4.950 | **0,00** |
| 1 | `E228` | BACTIRAM 3000 | 5.499 | 5.501 | +2 *(+1 × 2 em 3 min)* | **0,00** |
| 521 | `E486` | BACTIREP THPS 75 | 286 | 0 | -286 | **0,00** |
| 18 | `E237` | BACTIREP THPS 75 | 143 | 0 | -143 | **0,00** |
| 694 | `E621` | DICLOROISOCIANURATO DE SODIO 60% BD 14 kg | 350 | 308 | -42 | **0,00** |

### 4.2. Categoria B — Principais Lotes com Ghost Stock ou Zeramento Indevido no Banco (Cadeia Tanka / Saída sem Sync)

| `id` (DB) | Código | Produto | Lote | Saldo Banco | Saldo UI (`computeEstoqueSaldo`) | Diferença (Banco − UI) | Diagnóstico |
|---:|---|---|---|---:|---:|---:|---|
| 817 | `E677` | METANOL | — | 29.670,00 | 1.765,22 | **+27.904,78** | Saídas via Tanka não dispararam `syncEstoqueSaldos` |
| 648 | `E586` | SCAVENREP O2BS | — | 31.412,00 | 5.212,00 | **+26.200,00** | Saídas via Tanka não dispararam `syncEstoqueSaldos` |
| 865 | `E711` | REPCLEAN | — | 25.000,00 | 0,00 | **+25.000,00** | Expedido via Tanka, banco congelado |
| 980 | `E786` | METANOL | — | 38.640,00 | 21.612,62 | **+17.027,38** | Saídas parciais via Tanka não sincronizadas |
| 1024 | `E813` | REPCLEAN | `OF-1539-26` | **0,00** | **15.000,00** | **-15.000,00** | **Zerado indevidamente no banco** (`T637` → TANKA 34, ainda no pátio!) |
| 1025 | `E814` | REPCLEAN | `OF-1538-26` | **0,00** | **15.000,00** | **-15.000,00** | **Zerado indevidamente no banco** (`T636` → TANKA 34/32, ainda no pátio!) |
| 552 | `E514` | METANOL | — | 12.303,71 | 0,00 | **+12.303,71** | Expedido via Tanka, banco congelado |
| 925 | `E748` | PROSOLV SI 9081 | — | 21.600,00 | 9.676,94 | **+11.923,06** | Saídas via Tanka sem sync |
| 943 | `E763` | SCAVENREP O2BS | — | 10.000,00 | 0,00 | **+10.000,00** | Expedido via Tanka, banco congelado |
| 938 | `E758` | REPCLEAN | — | 10.000,00 | 0,00 | **+10.000,00** | Expedido via Tanka, banco congelado |
| 666 | `E604` | ALCOOL ANIDRO | — | 10.000,00 | 0,00 | **+10.000,00** | Expedido direto no pátio sem `t_saidas` fiscal |
| 877 | `E718` | METANOL | — | 20.912,00 | 13.630,61 | **+7.281,39** | Saídas via Tanka sem sync |
| 705 | `E632` | METANOL | — | 7.005,48 | 0,00 | **+7.005,48** | Expedido via Tanka, banco congelado |
| 824 | `E683` | PROSOLV EB 7156 | — | **15.340,00** | **20.490,00** | **-5.150,00** | **Subestimado no banco** (saída não concluída/aguardando baixada indevidamente) |
| 546 | `E508` | METANOL | — | 6.335,56 | 1.187,86 | **+5.147,70** | Saídas via Tanka sem sync |
| 976 | `E782` | TRIETILENOGLICOL | — | 24.318,00 | 19.318,00 | **+5.000,00** | Saída de 5.000 L não sincronizada |
| 706 | `E633` | PROSOLV SI 9081 | — | 5.520,00 | 522,88 | **+4.997,12** | Saídas via Tanka sem sync |

### 4.3. Categoria C — Impacto das Alterações Locais Não Commitadas (`HEAD` `2ca300a` vs Working Tree)

As alterações locais ainda não commitadas em `src/modules/transbordo/lib/estoqueSaldo.js` alteram o resultado de `computeEstoqueSaldo` em **6 lotes**:

| Código | Saldo Banco | Saldo `HEAD` (`2ca300a`) | Saldo Working Tree | Delta (WT − HEAD) | Alerta de Auditoria |
|---|---:|---:|---:|---:|---|
| `E232` | 112,15 | 112,15 | 0,00 | -112,15 | Zera resíduo antigo |
| `E236` | 8.875,95 | 8.875,95 | 5.000,00 | -3.875,95 | Revisar com evidência física antes do commit |
| `E305` | 3.317,64 | 3.317,64 | 0,00 | -3.317,64 | Revisar com evidência física antes do commit |
| `E344` | 2.438,21 | 2.438,21 | 0,00 | -2.438,21 | Revisar com evidência física antes do commit |
| **`E809`** | **21.125,00** | **18.250,00** | **15.375,00** | **-2.875,00** | **ATENÇÃO:** `PROSOLV SI 9081` já tem físico real (`58.076 kg`) acima do motor (`49.454 kg`); essa redução adicional de `-2.875 kg` pode estar baixando em duplicidade! |
| `E810` | 30.000,00 | 30.000,00 | 27.531,10 | -2.468,90 | Revisar antes do commit |

---

## 5. RECONCILIAÇÃO DE MATÉRIAS-PRIMAS (`MATERIA_PRIMA` — INDUSTRIALIZAÇÃO)

Foram auditados **100% dos 368 lotes** de `origem = 'MATERIA_PRIMA'` comparando `saldo_final` com `saldo_inicial - SUM(consumos em 01_lista_producoes) - SUM(ind_retornos_perdas)` (respeitando conversões unidade/densidade):

- **346 de 368 lotes (94,0%)** reconciliam **exatamente** (`diff = 0`).
- **22 lotes (6,0%)** apresentam divergência histórica:
  - **`ÁGUA` (`id=141`, lote `00000`)**: `saldo_inicial = 100.000`, consumos acumulados em OPs = `682.098,74`, `saldo_final = 7.283,54` (reabastecimento contínuo por ajuste direto sem criação de novas entradas).
  - **21 lotes antigos** (`E48`, `E50`, `E4`, `E38`, `E107`, `E457`, entre outros): zerados ou ajustados diretamente sem registro de entrada/perda correspondente.
- **Saneamento de chaves de lote:** 2 lotes possuem espaços/tabulações ocultas (`"\tH171Q94003"` `id=264` e `"H171QBA009 "` `id=675`).
- **Regra `produto_id IS NULL`:**
  - **267 registros** com `saldo_final <= 0` → **CONFORMES à regra estabelecida** (mantidos sem erro).
  - **102 registros ativos** com `saldo_final > 0` → **INCONSISTÊNCIA ALTA** (`AUD-HIGH-05`), sendo 100 imediatamente vinculáveis a `01_cadastro_produtos` (98 por código, 2 por nome).

---

## 6. SALDOS ILOCALIZÁVEIS E DESCASAMENTO DE LOCALIZAÇÃO NO BANCO

1. **102 lotes `ARMAZENAGEM`** possuem split `saldo_embalado / saldo_tanque / saldo_tanka` desatualizado no banco porque `syncEstoqueSaldos()` (`estoqueSaldo.js:4269`) envia apenas `{ id, saldo_final }`.
2. **2 lotes ativos possuem `saldo_final > 0` sem localização atribuível (`emb=0, tq=0, tk=0`)**:
   - **`E271` (`id=44`, `PROSOLV HS 8785`)**: `saldo_final = 11.500,3 kg`, porém `calcLoc = { emb: 0, tq: 0, tk: 0 }`.
   - **`E324` (`id=334`, `PROSOLV SI 9039`)**: `saldo_final = 3.428 kg`, porém `calcLoc = { emb: 0, tq: 0, tk: 0 }`.
