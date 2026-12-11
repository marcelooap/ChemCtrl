# AUDITORIA DE ENTRADAS, PRODUÇÕES, TRANSBORDOS, BLOQUEIOS E CÁLCULOS

**Data:** 11/12/2026 | **Abrangência:** 100% integral das tabelas operacionais (`01_estoque_produtos`, `01_lista_producoes`, `01_cadastro_pedidos_ind`, `01_transbordos`, `01_expedicao`, `t_estoque_bloqueios`, `t_filtracoes`, `ind_retornos_perdas`, `01_config_tarifa`, `t_faturamento_tarifas_vasilhames`).

---

## 1. AUDITORIA DE ENTRADAS E RECEBIMENTOS (SEÇÃO 9)

- **Total auditado:** **963 registros** em `01_estoque_produtos` (595 `ARMAZENAGEM` + 368 `MATERIA_PRIMA`).
- **Validação `PENDENTE`/`VALIDADO`:** 100% dos 963 registros constam como `VALIDADO`; 203 registros de leitura em `t_validacao_leituras`.
- **Contabilização única:** 0 duplicidades de `legacy_estoque_id` ou `codigo` de entrada.
- **Problemas encontrados nas Entradas:**
  1. **Ausência de `produto_id` em entradas ativas de Matéria-Prima (`AUD-HIGH-05`):** 102 registros de `MATERIA_PRIMA` com `saldo_final > 0` foram salvos com `produto_id = NULL` (causa: `rowFromMp()` em `estoqueProdutos.js` não mapeia `produto_id`). Destes, 100 possuem correspondência exata em `01_cadastro_produtos` (98 pelo código, 2 pelo nome). *(Os 267 registros com `saldo <= 0` e `produto_id NULL` estão conformes à regra operacional.)*
  2. **Reentrada pós-cancelamento gerando composição 2× (`AUD-CRIT-06`, `AUD-HIGH-01`):** A reentrada `E691` (`METANOL`, `2026-11-25`) após o cancelamento falho da saída `S307` (`2026-11-24`) concatenou as novas fatias sobre as fatias antigas de `T424` nos tanques `1493`, `1494` e `1495` (resultando em `10.000 L` em tanques de `5.000 L` e `3.000 L` em tanque de `1.500 L`).
  3. **Entrada com consumo sem entrada correspondente (`AUD-HIGH-06`):** `ÁGUA` (`id=141`, lote `00000`) possui `saldo_inicial = 100.000` mas consumo registrado em OPs de `682.098,74` e `saldo_final = 7.283,54` — reabastecida por alteração direta sem registro de entrada.
  4. **Entradas de `REPCLEAN` zeradas no banco imediatamente após transbordo para Tanka (`AUD-CRIT-02`):** `E813` (`id=1024`, `OF-1539-26`, `15.000 L`) e `E814` (`id=1025`, `OF-1538-26`, `15.000 L`) entraram em `10/12/2026`, foram transferidas via `T637`/`T636` para **TANKA 34 e TANKA 32**, e aparecem com `saldo_final = 0` no banco!
  5. **Lotes com caracteres de controle / espaços (`AUD-HIGH-06`):** `id=264` (`"\tH171Q94003"`) e `id=675` (`"H171QBA009 "`).

---

## 2. AUDITORIA DE PRODUÇÕES E ORDENS DE PRODUÇÃO (SEÇÃO 10)

- **Total auditado:** **347 produções** (`01_lista_producoes`: 339 `Finalizado`, 6 `Cancelado`, 2 `Aguardando Início`), **91 pedidos** (`01_cadastro_pedidos_ind`: 87 `Finalizado`, 3 `Pendente`, 1 `Em produção`), **103 receitas** (`01_receitas`), **66 retornos/perdas** (`ind_retornos_perdas`: 38 Retorno de MP Não Aplicada, 28 Perda em Processo) e **1.486 resultados de CQ** (`01_resultados_cq`).
- **Pontos Aprovados:**
  - Consumo de matéria-prima via RPC `adjust_raw_material_stock` (atômica com validação de lote bloqueado por `ep_assert_lotes_disponiveis`) reconcilia **346 de 368 (94,0%)** lotes de MP com exatidão.
  - Nenhuma produção duplicada detectada; OPs canceladas (6) não geraram saldos negativos.
  - `01_checklist_op` está vazia (`0` linhas) em produção (verificar se o trigger `trg_require_operational_checklist` está desabilitado ou condicional).
- **Problemas Encontrados:**
  1. **100% dos 44 vasilhames ativos `No Pátio` gerados por OP têm `produto_id = NULL`** (`AUD-HIGH-05`).
  2. **22 de 368 lotes de MP divergem** do balanço `SI − OPs − Retornos/Perdas` (`AUD-HIGH-06`: `ÁGUA id=141` + 21 MPs históricas `E48`, `E50`, `E4`, `E38`, `E107`, `E457`, etc.).
  3. **Vasilhame ativo `14928-8` (`id_registro: 1705`, `OP354`)** tem `volume = 355 L` no cabeçalho vs `5.000 L` na composição (`AUD-CRIT-07`).
  4. **59 vasilhames** da Industrialização tiveram `lote` editado no cabeçalho sem atualizar `composicao` (`AUD-CRIT-05`).

---

## 3. AUDITORIA DE TRANSBORDOS — AMBOS OS MÓDULOS (SEÇÃO 11)

- **Total auditado:** **605 transbordos** em `01_transbordos` (**569** `origem_modulo = 'TRANSBORDO'` + **36** `origem_modulo = 'INDUSTRIALIZACAO'`).
- **Pontos Aprovados:**
  - **0 divergências** entre `SUM(origens)` e `SUM(destinos)` (tanto em volume quanto em massa) em todos os 605 registros.
  - **0 `cliente_id` nulos** nos 605 registros.
  - Código sequencial atribuído corretamente via trigger `trg_01_transbordos_assign_codigo`.
- **Problemas Encontrados:**
  1. **Quebra de rastreabilidade na transferência Tanka → Vasilhame (`AUD-CRIT-04`):** Ao registrar transbordo saindo de uma Tanka, a composição gravada no vasilhame destino registra o **UUID da Tanka** (354 fatias) ou **`NULL`** (366 fatias) em vez dos `01_estoque_produtos.id` reais presentes na Tanka. Embora o volume total bata (`sum(origens) == sum(destinos)`), **a composição por origem é perdida no destino**.
  2. **16 transbordos com `produto_id = NULL`** (`AUD-HIGH-05`).
  3. **Desconexão entre módulos em Tankas compartilhadas (`AUD-HIGH-03`):** `TANKA 36` (`SISBRAX ACE 75`) recebeu `38.844 L` em `01_transbordos`, mas expediu via `01_expedicao` (Industrialização) sem registrar saída em `01_transbordos`, deixando o saldo calculado da Tanka em `38.844 L` (capacidade física: `26.000 L`).
  4. **Tabelas legadas ainda existentes (`AUD-MED-03`):** `t_transbordos` (562 linhas) e `ind_transbordo_ind` (107 linhas) continuam no banco (`088_drop_legacy_transbordo_tables.sql` não executado).

---

## 4. AUDITORIA DE BLOQUEIOS DE LOTES (SEÇÃO 13)

- **Total auditado:** **15 registros** em `t_estoque_bloqueios` (**10 com `ativo = true`**) cruzados com `01_estoque_produtos.bloqueado`.
- **Arquitetura:** A migration `089_bloqueio_saldo_granular.sql` implementou corretamente RPCs `SECURITY DEFINER` com checagem de administrador (`ep_bloquear_saldo_lote`, `ep_desbloquear_saldo_lote`, `ep_listar_bloqueios_ativos`, `ep_assert_lotes_disponiveis`, `ep_assert_origens_nao_bloqueadas`), histórico imutável de eventos, justificativa, usuário e data/hora, e bloqueio granular por local (`embalado`, `tanque`, `tanka`, `total`), descontando do **saldo disponível** sem subtrair do **saldo físico**.
- **Inconsistências encontradas (`AUD-HIGH-07`):**
  1. **3 lotes bloqueados dessincronizados com `t_estoque_bloqueios`:** `MP 122` (`id=320`), `SODIUM HYPOCHLORITE CMD` (`id=798`) e `SODIUM HYPOCHLORITE CMD` (`id=644`) estão com `01_estoque_produtos.bloqueado = true`, porém seus registros em `t_estoque_bloqueios` têm `ativo = false` e `quantidade_bloqueada = NULL` (resquício pré-migration 089).
  2. **Diferença de arredondamento em bloqueio ativo:** `E266` (`id=39`, `PROSOLV HS 8785`) possui `39.479,5 kg` bloqueados contra `saldo_final = 39.480 kg` (`0,5 kg` remanescente como "disponível").
  3. **Dados de teste em produção:** 2 registros de bloqueio/desbloqueio com `motivo = 'teste'` criados para `E814` constam no histórico de produção.

---

## 5. AUDITORIA DE CÁLCULOS, CONVERSÕES, FILTRAÇÃO E FATURAMENTO (SEÇÃO 14)

- **Massa × Volume × Densidade (`01_vasilhames`):** 0 divergências > 2% nos 1.986 vasilhames com densidade preenchida — fórmula `massa = volume * densidade` consistente.
- **Precisão decimal e tolerância residual (`estoqueSaldo.js:2785`):** Tratamento explícito de resíduo clássico `L × densidade` (`<= TOLERANCIA_ALINHAMENTO_MASSA_KG`) sem zerar saldos parciais inteiros legítimos — boa prática.
- **Filtrações (`t_filtracoes` = 256; `t_elementos_filtrantes` = 6):** Registros consistentes, porém a classificação de `produto_filtrado` na **Quitação de OT** está quebrada (`AUD-HIGH-04` — consulta `cadastro_produtos` retornando `404` em `quitacaoOt.js:624,816`).
- **Faturamento de Vasilhames (`AUD-MED-01`):** `t_faturamento_tarifas_vasilhames` contém apenas **1 linha** com `vigencia_inicio = '2026-02-01'` e `vigencia_fim = '2026-02-01'` (vigência expirada de 1 dia), impedindo o cálculo automático de tarifas para períodos posteriores a 01/02/2026.
- **Indicadores de Dashboards (`Painel` vs `Transbordo`):** KPIs que agregam `01_estoque_produtos.saldo_final` diretamente do banco herdam os desvios de `AUD-CRIT-02` e `AUD-CRIT-03` (ex.: `+76,7 t` fantasma de `METANOL` e `+15 t` de `METILDIETANOLAMINA`).
