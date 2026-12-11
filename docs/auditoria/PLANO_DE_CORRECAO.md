# PLANO DE CORREÇÃO — CHEMCTRL (SEM IMPLEMENTAÇÃO)

**Data:** 11/12/2026 | **Status:** **APENAS DIAGNÓSTICO E PLANEJAMENTO — NENHUMA CORREÇÃO FOI IMPLEMENTADA.**  
Aguarda análise e autorização expressa antes de qualquer modificação em código, schema ou dados.

---

## 1. PROBLEMAS CRÍTICOS DE SEGURANÇA, ESTOQUE E RASTREABILIDADE (PRIORIDADE P0)

### P0.1 — Blindagem de `ind_lista_usuarios` e RLS nas tabelas operacionais (`AUD-CRIT-01`)
- **O que corrigir:** Eliminar exposição pública de `ind_lista_usuarios` (especialmente coluna `senha` em texto puro e `senha_hash`) e substituir políticas `allow_all_*` por RLS validado por sessão/perfil no backend.
- **Por que está incorreto / Origem:** A chave `anon` do bundle frontend hoje lê senhas em texto puro de todos os 24 usuários e tem acesso irrestrito às tabelas `01_*` e `t_*`.
- **Arquivos envolvidos:** `src/lib/supabaseShared.js`, `src/modules/industrializacao/api/supabaseClient.js`, novas migrations SQL em `src/modules/industrializacao/sql/`.
- **Tabelas afetadas:** `ind_lista_usuarios`, `01_estoque_produtos`, `01_vasilhames`, `01_transbordos`, `01_expedicao`, `01_lista_producoes`, `t_saidas`, `01_clientes`, `t_estoque_bloqueios`, demais tabelas `01_*` e `t_*`.
- **Migration necessária:** **SIM** (a) garantir `senha_hash` 100% preenchido e dropar coluna `senha`; (b) revogar `SELECT` direto de `anon` em `ind_lista_usuarios` expondo projeção segura via RPC `SECURITY DEFINER`; (c) implementar RLS verificando `has_valid_session()` + papel/permissão + isolamento de `cliente_id` para perfil `Cliente`.
- **Correção de dados históricos:** Remoção de texto puro na coluna `senha` após migrar qualquer conta pendente para bcrypt.
- **Como validar:** Testes automatizados `curl`/PostgREST sem `x-session-id` (devem retornar `401/403` ou `0` linhas em todas as tabelas protegidas) e com sessões de cada perfil (`Administrador`, `Supervisor`, `Operacional`, `Visualização`, `Cliente`).
- **Riscos:** Quebra de alguma tela que faça query sem enviar o header `x-session-id` ou que dependa de acesso público (rotas `/consulta-*` devem continuar usando exclusivamente RPCs `get_public_*`). Mitigação: testar todas as rotas em staging antes de aplicar em produção.

### P0.2 — Separação estrutural entre Origem (`origem_estoque_id`) e Lote Operacional (`lote_original` vs `lote_operacional`) + Histórico (`AUD-CRIT-04`, `AUD-CRIT-05`)
- **O que corrigir:**
  1. Em `01_vasilhames.composicao[]`, padronizar os campos obrigatórios por fatia: `origem_estoque_id` (referência estável para `01_estoque_produtos.id`), `origem_tanka_id` (opcional, quando passou por Tanka — nunca sobrescrevendo `origem_estoque_id`!), `lote_original` (imutável), `lote_operacional` (exibido/editável na etiqueta), `quantidade_l`, `quantidade_kg`.
  2. Ao realizar transbordo **Tanka → Vasilhame**, desdobrar na composição do vasilhame destino as origens reais de `01_estoque_produtos` presentes na Tanka (em vez de gravar o UUID da Tanka em `estoque_id`).
  3. Em `applyEditedLotesToComposicao()` (`src/modules/transbordo/lib/vasilhameComposicao.js:2249`), preservar `origem_estoque_id` e `lote_original`, proibir criação de fatia órfã sem vínculo de origem (ou exigir origem explícita) e gravar trilha de auditoria em nova tabela `01_vasilhames_lote_historico` (quem alterou, quando, `vasilhame_id`, `origem_estoque_id`, `lote_anterior`, `lote_novo`, `motivo`).
  4. Na Industrialização (`src/modules/industrializacao/pages/Vasilhames.jsx:935`), sincronizar edição de lote/volume com `composicao` preservando `lote_original` e impedindo divergência `volume != sum(composicao)`.
- **Arquivos envolvidos:** `src/modules/transbordo/lib/vasilhameComposicao.js`, `src/modules/transbordo/pages/Vasilhames.jsx`, `src/modules/transbordo/pages/Transbordo.jsx`, `src/modules/transbordo/lib/estoqueSaldo.js`, `src/modules/industrializacao/pages/Vasilhames.jsx`.
- **Tabelas afetadas:** `01_vasilhames`, nova `01_vasilhames_lote_historico`.
- **Migration necessária:** **SIM** (criação de `01_vasilhames_lote_historico` + trigger/constraint opcional de integridade).
- **Correção de dados históricos:** Backfill controlado (em staging primeiro) das 354 fatias com `tanka_uuid` e 366 com `estoque_id NULL` usando o ledger `01_transbordos` + preenchimento de `lote_original` a partir de `01_estoque_produtos.lote` e saneamento dos 59 vasilhames da Industrialização.
- **Como validar:** Testes unitários e E2E em staging com tanque de 2 e 3 lotes, 2 origens compartilhando o mesmo lote, renomeação manual de lote na tela de Vasilhames, carregamento parcial/total e conferência de baixa exata por `origem_estoque_id`.
- **Riscos:** Alteração no formato JSONB de `composicao` pode impactar telas que leem `c.lote` ou `c.estoque_id` diretamente. Mitigação: manter compatibilidade retroativa (`lote` = `lote_operacional`, `estoque_id` = `origem_estoque_id`).

### P0.3 — Fonte única de verdade para saldos em `01_estoque_produtos` e inclusão obrigatória de `01_estoque_ajuste` (`AUD-CRIT-02`, `AUD-CRIT-03`, `AUD-CRIT-09`)
- **O que corrigir:**
  1. Carregar `01_estoque_ajuste` obrigatoriamente dentro de `syncEstoqueSaldos()` (`src/modules/transbordo/lib/estoqueSaldo.js:4250`), `src/modules/painel/pages/operacional/Estoque.jsx:179` e `src/modules/transbordo/pages/SaidaForm.jsx:332`.
  2. Persistir em `syncEstoqueSaldos()` não apenas `saldo_final`, mas também a distribuição correta de `saldo_embalado`, `saldo_tanque`, `saldo_tanka` e `saldo_baixado`.
  3. Corrigir `resolveEstoqueIdsFromSaidaConvencional()` (`estoqueSaldo.js:2708`) e o fluxo de saída direta no pátio para sempre resolver e sincronizar **todas** as origens `01_estoque_produtos` (incluindo cadeias via Tanka).
  4. Como solução estrutural definitiva: migrar a consolidação de saldos para uma RPC/ledger transacional no PostgreSQL acionada por `t_saidas`, `01_transbordos`, `01_vasilhames` e `01_estoque_ajuste`, eliminando a dependência de sincronização best-effort no cliente React.
  5. Revisar criteriosamente as alterações locais não commitadas no Working Tree (`estoqueSaldo.js`, especialmente os 6 lotes impactados como `E809` de `PROSOLV SI 9081`) antes de qualquer commit.
- **Arquivos envolvidos:** `src/modules/transbordo/lib/estoqueSaldo.js`, `src/modules/transbordo/lib/saidaFiscal.js`, `src/modules/transbordo/services/estoqueProdutos.js`, `src/modules/painel/pages/operacional/Estoque.jsx`, `src/modules/transbordo/pages/SaidaForm.jsx`.
- **Tabelas afetadas:** `01_estoque_produtos`, `01_estoque_ajuste`.
- **Migration necessária:** **SIM** (para ledger/RPC transacional no banco).
- **Correção de dados históricos:** **SIM — após conferência física em campo com a equipe operacional** dos 47 lotes divergentes (destaque urgente para **`REPCLEAN` `E813`/`E814` [-30.000 L]**, **`METANOL` [+76.671 kg]**, **`SCAVENREP O2BS` [+40.076 L]**, **`PROSOLV SI 9081`**, **`PROSOLV EB 7156` [-5.150 kg]**, **`ALCOOL ANIDRO` `E604`**, **`E271` e `E324`** ilocalizáveis e os **9 lotes com ajustes manuais**, verificando também o `+1` duplicado em `E228/id=1`).
- **Como validar:** Rodar script independente de balanço de massa (`Entradas − Saídas == Físico Pátio+Tanka+Emb == DB saldo_final == UI todas as telas`) exigindo **0 divergências**.
- **Riscos:** Recálculo em massa sem validação física prévia pode alterar saldos usados em faturamento ou reservas ativas. Mitigação: reconciliar lote a lote com aprovação formal da operação.

---

## 2. PROBLEMAS DE ENTRADAS E SAÍDAS (PRIORIDADE P1)

### P1.1 — Saneamento e prevenção de saídas duplicadas, canceladas e órfãs (`AUD-CRIT-06`, `AUD-CRIT-08`, `AUD-HIGH-01`, `AUD-HIGH-02`)
- **O que corrigir:**
  1. Impedir que um mesmo `vasilhame_id` seja incluído em mais de uma saída com `status = 'enviado_fiscal'` (validação no backend/RPC e índice/constraint ou trigger em `t_saidas`).
  2. No cancelamento de saída (`saidaFiscal.js`), garantir atomicamente `enviado_ao_fiscal = false`, reversão do `status` dos vasilhames para `'No Pátio'` (limpando `data_saida`) e ressincronização de `01_estoque_produtos`.
  3. Bloquear exclusão física (`DELETE`) de registros em `01_vasilhames` referenciados por `t_saidas` ou `01_expedicao` (adotar soft-delete ou trigger `BEFORE DELETE`).
  4. Na reentrada de vasilhame com mesma placa, sempre criar registro novo com `composicao` limpa (nunca concatenar fatias de ciclo anterior).
- **Arquivos envolvidos:** `src/modules/transbordo/lib/saidaFiscal.js`, `src/modules/transbordo/pages/SaidaForm.jsx`, `src/modules/transbordo/pages/Entrada.jsx`, migration SQL de proteção.
- **Tabelas afetadas:** `t_saidas`, `01_vasilhames`, `01_estoque_produtos`.
- **Correção de dados históricos:**
  - Investigar e sanear os **4 vasilhames duplicados** em `S027` (`a592d47e`, `27d37db9`, `d9b021ff`) e `S354`/`S020` (`fa0ffae4`).
  - Corrigir `S307` (`enviado_ao_fiscal = false`) e limpar as **10 composições 2× duplicadas** (`889–892`, `1493–1495`, `1621`, `1900`, `788`).
  - Conciliar os **4 itens órfãos** (`183a9b16`, `da6c3c06`) em `t_saidas`.
- **Como validar:** Re-executar auditoria de duplicidade em `t_saidas` (= 0), órfãos (= 0) e razão `sum(composicao)/volume` (= 1,00 ± tolerância).

---

## 3. PROBLEMAS DE PRODUÇÃO, TRANSBORDO E BLOQUEIOS (PRIORIDADE P1)

### P1.2 — Integridade de `01_vasilhames` na Industrialização e unicidade de Tankas ativas (`AUD-CRIT-07`, `AUD-HIGH-03`)
- **O que corrigir:**
  1. Criar índice único parcial em `01_vasilhames` impedindo dois registros simultâneos `status = 'No Pátio'` para a mesma `placa`/Tanka.
  2. Integrar expedições da Industrialização (`01_expedicao`) saindo de Tankas compartilhadas ao ledger de Tankas para que o saldo de `TANKA 36` (`SISBRAX ACE 75`) reflita as saídas corretamente.
  3. Validar no servidor que o saldo líquido de uma Tanka não exceda sua capacidade nominal (`01_cadastro_tanka.capacidade`) além de tolerância técnica configurável.
- **Correção de dados históricos:** Conciliar fisicamente no pátio: **`14928-8`** (`id_registro 1705`: `355 L` vs `5.000 L`), **`TANKA 38`** (`1667` vs `1829`), **`TANKA 41`** (`1720` zerado → encerrar), **`TANKA 34`** (`+2.562 L` acima da cap.) e **`TANKA 36`** (`+12.844 L`).

### P1.3 — Preenchimento obrigatório de `produto_id` em MP, Vasilhames Ind. e Transbordos (`AUD-HIGH-05`, `AUD-HIGH-06`)
- **O que corrigir:**
  1. Atualizar `rowFromMp()` (`src/modules/transbordo/services/estoqueProdutos.js` / serviços da Industrialização) e criação de vasilhames da Industrialização para sempre gravar `produto_id` válido de `01_cadastro_produtos` quando `saldo > 0` (mantendo a regra operacional de `produto_id = NULL` apenas para registros históricos zerados `saldo <= 0`).
  2. Aplicar `.trim()` e sanitização de caracteres de controle no campo `lote` ao salvar.
- **Correção de dados históricos:** Backfill de `produto_id` nos **100 de 102** registros ativos de `MATERIA_PRIMA` com match exato, nos **44 vasilhames ativos** da Industrialização, nos **16 `01_transbordos`**, e trim nos lotes `id=264` (`"\tH171Q94003"`) e `id=675` (`"H171QBA009 "`). Avaliar criação de política de reabastecimento formal para utilidades contínuas como `ÁGUA` (`id=141`).

### P1.4 — Sincronização de Bloqueios Legados e limpeza de dados de teste (`AUD-HIGH-07`)
- **O que corrigir:** Reconciliar os 3 lotes (`id=320`, `798`, `644`) que estão `bloqueado = true` em `01_estoque_produtos` sem registro `ativo = true` em `t_estoque_bloqueios`; revisar resíduo de `0,5 kg` em `E266` (`id=39`); arquivar/remover os 2 eventos `motivo = 'teste'` de `E814` (com aprovação do administrador).

---

## 4. PROBLEMAS DE CÁLCULOS, INDICADORES E FATURAMENTO (PRIORIDADE P2)

### P2.1 — Corrigir tabela `cadastro_produtos` → `01_cadastro_produtos` em `quitacaoOt.js` (`AUD-HIGH-04`)
- **O que corrigir:** Substituir `.from('cadastro_produtos')` por `.from('01_cadastro_produtos')` em `src/modules/painel/lib/quitacaoOt.js:624` e `:816`, e remover o `catch { /* ignore */ }` silencioso (registrando log/erro observável).
- **Como validar:** Abrir **Painel → Operacional → Quitação de OT**, confirmar zero HTTP `404` na aba Network e validar que produtos com `filtrado = true` são classificados corretamente.

### P2.2 — Corrigir vigência de tarifas de vasilhames (`AUD-MED-01`)
- **O que corrigir:** Atualizar (via tela de Faturamento ou ajuste aprovado pela gestão) `vigencia_fim` em `t_faturamento_tarifas_vasilhames` (atualmente `2026-02-01` a `2026-02-01`) e adicionar alerta visual na interface quando não houver tarifa vigente na data do faturamento.

---

## 5. PROBLEMAS DE INTERFACE E MELHORIAS ESTRUTURAIS (PRIORIDADE P2 / P3)

### P2.3 — Remover escrita silenciosa em tela de leitura e padronizar tipos de embalagem (`AUD-MED-02`, Seção 17)
- **O que corrigir:**
  1. Extrair `reconcileVasilhamesFromEntradas` do fluxo de abertura passiva de `src/modules/transbordo/pages/Estoque.jsx:201` para ação explícita administrativa ou transação na criação da entrada.
  2. Padronizar `'IBC – 1.000 L'` (en-dash, 14 registros) e `'IBC - 1.000 L'` (hífen, 9 registros) em `01_vasilhames.tipo` para uma única constante compartilhada.

### P3.1 — Descomissionamento de tabelas legadas (`AUD-MED-03`)
- **O que corrigir:** Após confirmar que nenhum script externo/relatório consulta `t_transbordos` (562 linhas) e `ind_transbordo_ind` (107 linhas) — incluindo atualizar `src/modules/transbordo/sql/update_operadores_nomes.mjs` — executar `088_drop_legacy_transbordo_tables.sql` com backup prévio.

---

## 6. SEQUÊNCIA RECOMENDADA DE EXECUÇÃO (APÓS AUTORIZAÇÃO)

1. **Fase 1 (Emergencial — Segurança):** `P0.1` (eliminar exposição de `ind_lista_usuarios.senha` e endurecer RLS).
2. **Fase 2 (Rápido / Zero risco de regressão):** `P2.1` (`quitacaoOt.js` 404), `P0.3` item 1 (`ajustes` em `Painel/Estoque`, `SaidaForm` e `syncEstoqueSaldos`), `P2.2` (tarifa de vasilhames).
3. **Fase 3 (Núcleo de Integridade & Rastreabilidade):** `P0.2` (`origem_estoque_id` + `lote_original` + histórico), `P1.1` (travas em `t_saidas`), `P1.2` (unicidade de Tankas e Ind.), `P1.3` (`produto_id`).
4. **Fase 4 (Saneamento de Dados Históricos em Produção):** Com conferência física prévia da operação e backup completo antes de qualquer `UPDATE` em produção.
5. **Fase 5 (Evolução Arquitetural):** Ledger transacional de saldos no PostgreSQL + descomissionamento das tabelas legadas (`P3.1`).
