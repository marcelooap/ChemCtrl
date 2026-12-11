# RASTREAMENTO DE ORIGENS, COMPOSIÇÃO DE VASILHAMES E ALTERAÇÃO DE LOTES

**Data:** 11/12/2026 | **Abrangência:** 100% de `01_vasilhames` (**1.986 registros**: 1.316 `TRANSBORDO`, 670 `INDUSTRIALIZACAO`), **1.592 fatias** de composição do Transbordo e **963 registros** de `01_estoque_produtos`.

---

## 1. AUDITORIA DA COMPOSIÇÃO POR ORIGEM EM `01_vasilhames` (SEÇÃO 6)

### 1.1. Classificação Integral das 1.592 Fatias de Composição (`origem_modulo = 'TRANSBORDO'`)

| Tipo de Vínculo na Fatia (`composicao[]`) | Quantidade de Fatias | % do Total | Permite Rastreabilidade Direta por ID? |
|---|---:|---:|---|
| `estoque_id` / `entrada_id` válido em `01_estoque_produtos` | **856** | **53,8%** | **SIM** |
| `estoque_id` contém **UUID de Tanka (`01_cadastro_tanka.id`)** | **354** | **22,2%** | **NÃO** (aponta para o equipamento Tanka, não para o registro de origem do estoque) |
| `estoque_id = NULL` e `entrada_id = NULL` | **366** | **23,0%** | **NÃO** (depende de string `lote`, vulnerável a edição manual e lotes repetidos) |
| `estoque_id` **órfão** (ausente em `01_estoque_produtos` e `01_cadastro_tanka`) | **16** | **1,0%** | **NÃO** (referência quebrada) |
| **TOTAL** | **1.592** | **100,0%** | **46,2% das fatias NÃO têm referência estável de origem** |

### 1.2. Conferência de Soma de Composição vs. Volume do Tanque

- **Transbordo — 10 vasilhames com composição duplicada (2× o volume do tanque — `AUD-CRIT-06`):**
  - `id_registro` **`889`, `890`, `891`, `892`** (`REPCLEAN`): `volume = 5.000 L`, `sum(composicao) = 10.000 L` (fatia de `T121` concatenada sobre entrada posterior).
  - `id_registro` **`1493`, `1494`** (`METANOL`): `volume = 5.000 L`, `sum(composicao) = 10.000 L`; **`1495`**: `volume = 1.500 L`, `sum(composicao) = 3.000 L` (reentrada `E691` após cancelamento falho de `S307` manteve fatia de `T424`).
  - `id_registro` **`1621`**, **`1900`**, **`788`**: divergência semelhante.
- **Industrialização — 1 vasilhame ativo `No Pátio` com divergência severa (`AUD-CRIT-07`):**
  - `id_registro: 1705` (`5e3fa366-...`, placa `14928-8`, `RO SC F656`, `No Pátio`): `volume = 355 L` vs `composicao[0].volume_atual = 5.000 L` (`OP354`) — **diferença de `-4.645 L`**.
  - **167 de 670** vasilhames históricos da Industrialização não possuem `composicao` preenchida (`AUD-MED-03`).

---

## 2. AUDITORIA CRÍTICA DA ALTERAÇÃO DO NÚMERO DO LOTE NA TELA DE VASILHAMES (SEÇÃO 7)

### 2.1. Como Funciona Atualmente no Código

| Pergunta da Auditoria | Módulo **Transbordo** | Módulo **Industrialização** |
|---|---|---|
| **1. Tabela que armazena o lote exibido** | `01_vasilhames` (colunas `lote` + `composicao[].lote`) | `01_vasilhames` (coluna `lote`, separada de `composicao[].lote`) |
| **2. Função que realiza a alteração** | `applyEditedLotesToComposicao()` em `src/modules/transbordo/lib/vasilhameComposicao.js:2249-2323` | Edição direta de `editing.lot` em `src/modules/industrializacao/pages/Vasilhames.jsx:935` |
| **3. Modifica só o lote ou relacionamentos?** | Sobrescreve `c.lote` e seta `c.lote_manual = true`; se nova linha for criada (`:2266-2275`), grava **sem `estoque_id` / `entrada_id`** | Altera **apenas** `01_vasilhames.lote` no cabeçalho; **não** atualiza `composicao` |
| **4. Existe histórico da identificação anterior?** | **NÃO.** `edit.lote_original` existe apenas em memória como chave de busca e é descartado ao salvar | **NÃO.** Nenhum campo `lote_original` ou log de histórico |
| **5. ID do registro original permanece vinculado?** | Somente nas fatias que já tinham `estoque_id` de `01_estoque_produtos` (53,8%); nas demais (46,2%) fica Tanka UUID ou `NULL` | `composicao` preserva `op_number` / `production_id`, mas fica dessincronizada com o cabeçalho `lote` (**59 casos reais**) |
| **6. Alteração modifica ID de origem?** | Não modifica `estoque_id` existente, mas **apaga o elo** quando o usuário cria/substitui fatia ou quando `estoque_id` era nulo/Tanka | Não altera `production_id` em `composicao`, mas quebra consultas que usam `01_vasilhames.lote` |
| **7. Baixas posteriores usam ID original?** | **Parcialmente:** `estoqueSaldo.js` tenta `estoque_id` → cadeia FIFO de Tanka → **fallback por string `lote`** (frágil!) | Usa `vasilhame_id` / `production_id` em `01_expedicao`, mas relatórios e etiquetas leem `header.lote` |
| **8. Critério de busca nos carregamentos** | `t_saidas.itens[].vasilhame_id` → `01_vasilhames.composicao` → `weightForEstoqueInVasilhame` (`estoque_id` + Tanka FIFO + fallback `lote`) | `t_saidas.itens[].vasilhame_id` (`ind_vasilhame`) e `01_expedicao.vasilhame_id` |

### 2.2. Avaliação da Separação entre Origem e Identificação Operacional

| Requisito de Rastreabilidade | Status Atual no ChemCtrl |
|---|---|
| ID do registro original de estoque (`origem_estoque_id`) estável | **PARCIAL / QUEBRADO** (ausente em 46,2% das fatias do Transbordo) |
| ID do produto (`produto_id`) | **PARCIAL** (nulo em 100% dos 44 vasilhames ativos da Ind. e 102 MPs ativas) |
| ID do vasilhame (`vasilhame_id`) | **PRESERVADO** (exceto 4 itens órfãos em `t_saidas`) |
| Identificação **original** do lote (`lote_original`) | **AUSENTE** (sobrescrita em `applyEditedLotesToComposicao`) |
| Identificação **operacional atual** do lote (`lote_operacional`) | **EXISTE**, misturada no mesmo campo `lote` |
| Histórico das alterações de lote (quem, quando, de → para) | **AUSENTE** |

---

## 3. EVIDÊNCIAS REAIS NO BANCO — ALTERAÇÕES DE LOTE E LOTES COMPARTILHADOS

### 3.1. Quantitativos Reais Encontrados
- **341 vasilhames** do Transbordo com `lote_manual = true` (**337 já expedidos** em `t_saidas`).
- **185 fatias** com `composicao[].lote != 01_estoque_produtos.lote` da origem.
- **46 origens distintas** de `01_estoque_produtos` aparecendo sob **2 a 5 números de lote diferentes** nos vasilhames.
- **59 vasilhames** da Industrialização com `01_vasilhames.lote != composicao[0].lote` (ex.: cabeçalho `BRYC013072` vs composição `260717-075` da `OP75`).
- **115 números de lote compartilhados** entre origens distintas em `01_estoque_produtos`:
  - **90 chaves** repetidas no mesmo produto em entradas diferentes (ex.: `PA26-00936.001`, `OF-1424-26`, `OS-1627-26`);
  - **25 chaves** repetidas em **produtos diferentes** (ex.: `01/2627`, `09/26-27`, `OF-1420-26`).

---

## 4. CASOS REAIS RECONSTRUÍDOS DE PONTA A PONTA (TANQUES MULTI-LOTE E LOTE MANUAL)

### Caso Real 1 — Tanque Multi-Lote `No Pátio` com 3 Lotes, Lote Manual e Origem Tanka UUID (Perda de Origem Direta)
- **Vasilhame:** `id_registro: 1173` \| Placa: **`29553-3`** \| Produto: **`SCAVENREP O2BS`** \| Status: **`No Pátio`**
- **Composição armazenada em `01_vasilhames.composicao`:**
  | Fatia | Lote Apresentado | `lote_manual` | `estoque_id` Gravado na Fatia | Problema de Rastreabilidade |
  |---|---|---:|---|---|
  | 1 | `OF-1379-26` | `false` | `d709b3f8-...` (**TANKA 33**) | Aponta para o equipamento Tanka, **não** para `01_estoque_produtos` |
  | 2 | `OF-1415-26` | `false` | `d709b3f8-...` (**TANKA 33**) | Mesma Tanka UUID — indistinguível da fatia 1 pelo `estoque_id` |
  | 3 | `OF-1489-26` | **`true`** | `d709b3f8-...` (**TANKA 33**) | **Lote renomeado manualmente** sem `lote_original` + sem `estoque_id` de entrada → origem exata só inferida por heurística FIFO |
- **Impacto:** Quando `29553-3` for expedido, `resolveEstoqueIdsFromSaidaConvencional` recebe apenas o UUID da Tanka 33 na composição, dependendo integralmente do índice FIFO em memória para tentar localizar os lotes `E586`/`E763` etc. — exatamente o mecanismo que deixou **`+40.076 L` fantasma** em `SCAVENREP O2BS` no banco!

### Caso Real 2 — Tanque Multi-Lote `No Pátio` com 3 Lotes e Todos os `estoque_id = NULL`
- **Vasilhame:** `id_registro: 1277` \| Placa: **`14012-5`** \| Produto: **`PROSOLV SI 9207 DW`** \| Status: **`No Pátio`**
- **Composição:** 3 lotes distintos (`3749572`, `3756755`, `3760892`), **todos com `estoque_id = NULL` e `entrada_id = NULL`**.
- **Comparação com outro tanque do mesmo produto:** `id_registro: 599` (placa `25453-8`, `PROSOLV SI 9207 DW`, 3 lotes) — todas as 3 fatias com `estoque_id = 81793e40-...` (**TANKA 08**).
- **Conclusão:** Mesmo dentro do mesmo produto, o sistema grava padrões incompatíveis (`NULL` vs `tanka_uuid`), tornando impossível auditar a origem apenas por SQL relacional direto.

### Caso Real 3 — Origem Única Renomeada para 5 Lotes Operacionais Diferentes (Rastreabilidade Inversa)
- **Entrada Original:** `E237` (`01_estoque_produtos.id = 18`) \| Produto: **`BACTIREP THPS 75`** \| Lote Original: **`OF-1424-26`** *(também compartilhado por outra entrada!)*
- **Alterações na Tela de Vasilhames:** O material originado de `E237` foi expedido em vasilhames cujos lotes foram editados manualmente (`lote_manual = true`) para **5 identificações operacionais distintas**: `OS-1826-26`, `OS-1911-26`, `OS-1880-26`, `OS-1912-26`, `OS-1972-26`.
- **Reconstrução do Saldo Final:** O saldo calculado em runtime zerou (`0 L`) considerando o ajuste manual de `-143 L`, porém no banco `01_estoque_produtos.saldo_final` permanece **`143 L`** devido ao bug `AUD-CRIT-03` (`syncEstoqueSaldos` ignora `01_estoque_ajuste`).

### Caso Real 4 — Tanque com 2 Lotes, `lote_manual = true` e `estoque_id = NULL`
- **Vasilhame:** `b50f0bdf-...` \| Placa: **`30072-3`** \| Produto: **`SCAVENREP O2BS`**
- **Composição:** 2 fatias renomeadas manualmente para **`OS-2022-26`**, **ambas com `estoque_id = NULL`**.
- **Consequência:** Uma vez que o número original foi sobrescrito e `estoque_id` é `NULL`, **o registro do vasilhame perdeu completamente o vínculo direto com a entrada de origem**.

### Caso Real 5 — Industrialização: Lote Alterado no Cabeçalho Sem Sincronizar `composicao`
- **Vasilhame:** Origem `OP75` (`01_vasilhames`, `origem_modulo = 'INDUSTRIALIZACAO'`).
- **Lote Original na Composição (`composicao[0].lote`):** `260717-075`.
- **Lote Editado no Cabeçalho (`01_vasilhames.lote`):** `BRYC013072` (via `Industrializacao/Vasilhames.jsx:935`).
- **Reincidência:** **59 vasilhames** da Industrialização apresentam esse mesmo descompasso entre cabeçalho e composição.

---

## 5. SQL DE DIAGNÓSTICO (SOMENTE LEITURA)

```sql
-- Distribuição de qualidade dos vínculos em 01_vasilhames.composicao (Transbordo)
WITH fatias AS (
  SELECT v.id, v.id_registro, v.placa, v.produto_nome, v.status,
         c->>'lote' AS comp_lote,
         (c->>'lote_manual')::boolean AS lote_manual,
         nullif(trim(c->>'estoque_id'), '') AS est_id
  FROM public."01_vasilhames" v,
       LATERAL jsonb_array_elements(coalesce(v.composicao, '[]'::jsonb)) c
  WHERE v.origem_modulo = 'TRANSBORDO'
)
SELECT
  CASE
    WHEN est_id IS NULL THEN 'NULL'
    WHEN EXISTS (SELECT 1 FROM public."01_estoque_produtos" e WHERE e.id::text = est_id OR e.legacy_estoque_id::text = est_id) THEN 'ESTOQUE_VALIDO'
    WHEN EXISTS (SELECT 1 FROM public."01_cadastro_tanka" t WHERE t.id::text = est_id) THEN 'TANKA_UUID'
    ELSE 'ORFAO'
  END AS tipo_vinculo,
  count(*) AS qtd_fatias
FROM fatias
GROUP BY 1
ORDER BY 2 DESC;

-- Industrialização: cabeçalho vs composição divergentes
SELECT id_registro, placa, produto_nome, status, lote AS lote_cabecalho,
       composicao->0->>'lote' AS lote_composicao, volume, (composicao->0->>'volume_atual')::numeric AS comp_vol
FROM public."01_vasilhames"
WHERE origem_modulo = 'INDUSTRIALIZACAO'
  AND jsonb_array_length(coalesce(composicao, '[]'::jsonb)) > 0
  AND trim(coalesce(lote, '')) <> trim(coalesce(composicao->0->>'lote', ''))
ORDER BY id_registro DESC;
```
