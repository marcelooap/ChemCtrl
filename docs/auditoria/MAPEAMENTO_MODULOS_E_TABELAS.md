# MAPEAMENTO COMPLETO DE MÓDULOS, ARQUITETURA E TABELAS — CHEMCTRL

**Data:** 11/12/2026 | **Base:** `main` (`HEAD` `2ca300a`) + schema real em produção (`https://cpzibnwytukcgxeamfhp.supabase.co`)

---

## 1. VISÃO GERAL DA ARQUITETURA

O **ChemCtrl** é uma SPA React (Vite + Tailwind + Radix/shadcn) modularizada em **3 módulos de negócio** que compartilham **um único projeto Supabase** (`https://cpzibnwytukcgxeamfhp.supabase.co`, via `src/lib/supabaseShared.js` e `src/modules/industrializacao/api/supabaseClient.js`):

1. **Industrialização** (`src/modules/industrializacao/`, prefixo de rota `/industrializacao/*` e rotas raiz): gestão de receitas, pedidos, ordens de produção (OPs), consumo de matérias-primas, vasilhames de produto acabado, controle de qualidade (CQ/COA), transbordo industrial, expedição, inventário e portal do cliente.
2. **Transbordo / ChemFlow** (`src/modules/transbordo/`, prefixo `/transbordo/*`): armazenagem logística, recebimento/entradas (granel, vasilhame, embalado), tankagem (tankas fixas), operações de transbordo, gestão de vasilhames no pátio, filtração, saídas/envio fiscal e validações.
3. **Painel Corporativo** (`src/modules/painel/`, prefixo `/painel/*`): visão gerencial e comercial/logística transversal — solicitações de saída, reservas de material, agendamentos/carregamentos, recebimento, ordens de transbordo, estoque consolidado, quitação de OT, faturamento (serviços e vasilhames), permissões e configurações globais.

### Infraestrutura Compartilhada
- **Autenticação customizada:** `AuthContext.jsx` + RPC `login_user` / `validate_session` sobre `ind_lista_usuarios` e `sessions` (header `x-session-id` enviado nas chamadas ao cliente Supabase; **sem** Supabase Auth JWT nativo — todas as requisições PostgREST trafegam sob o role `anon`).
- **Controle de acesso (RBAC):** `AdminRoute`, `ModuleAccessRoute`, `ScreenAccessRoute` no frontend + tabelas `perfis`, `permissoes`, `perfil_permissoes`, `usuario_permissoes`, `perfil_auditoria` geridas por RPCs `SECURITY DEFINER`.
- **Migração para esquema unificado `01_*`:** Concluída para `01_estoque_produtos`, `01_vasilhames`, `01_transbordos`, `01_expedicao`, `01_lista_producoes`, `01_cadastro_produtos`, `01_clientes`, `01_cadastro_tanka`, `01_receitas`, `01_resultados_cq`, `01_cadastro_pedidos_ind`, `01_estoque_ajuste` e tabelas `01_config_*`. Tabelas `t_*` (saídas, agendamentos, reservas, bloqueios, filtrações, leituras, faturamento) e `ind_*` (usuários, retornos/perdas, programação) continuam ativas. As tabelas legadas `t_transbordos` e `ind_transbordo_ind` ainda existem no banco (drop pendente em `088_drop_legacy_transbordo_tables.sql`).

---

## 2. MAPA DE MÓDULOS, FUNCIONALIDADES, TABELAS E RELACIONAMENTOS

| Módulo | Funcionalidade / Página | Tabelas Utilizadas | Principais Relacionamentos |
|---|---|---|---|
| **Industrialização** | `Dashboard` / `Home` | `01_lista_producoes`, `01_cadastro_pedidos_ind`, `01_estoque_produtos`, `01_vasilhames` | `01_lista_producoes.order_id → 01_cadastro_pedidos_ind.id`; `01_estoque_produtos.origem = 'MATERIA_PRIMA'` |
| **Industrialização** | `Receitas` (`Receitas.jsx`) | `01_receitas`, `01_cadastro_produtos`, `01_clientes` | `01_receitas.ingredients` (JSONB) referencia MP por código/nome; `01_receitas.client_id → 01_clientes.id` |
| **Industrialização** | `Pedidos` (`Pedidos.jsx`) | `01_cadastro_pedidos_ind`, `01_receitas`, `01_clientes`, `01_lista_producoes` | `01_lista_producoes.order_id → 01_cadastro_pedidos_ind.id` |
| **Industrialização** | `OrdensProducao` / `NovaProducao` / `Producoes` / `ChecklistProducao` | `01_lista_producoes`, `01_receitas`, `01_estoque_produtos`, `01_vasilhames`, `01_checklist_op`, `01_config_misturadores`, `ind_retornos_perdas`, `t_estoque_bloqueios` | Consumo de MP via RPC `adjust_raw_material_stock` em `01_estoque_produtos`; geração de PA em `01_vasilhames` (`origem_modulo='INDUSTRIALIZACAO'`); verificação via `ep_assert_lotes_disponiveis` |
| **Industrialização** | `Estoque` (Matérias-Primas) (`Estoque.jsx`) | `01_estoque_produtos` (`origem='MATERIA_PRIMA'`), `01_cadastro_produtos`, `t_estoque_bloqueios`, `ind_retornos_perdas` | `01_estoque_produtos.produto_id → 01_cadastro_produtos.id` (**102 ativos com `produto_id NULL`**); `t_estoque_bloqueios.estoque_produtos_id → 01_estoque_produtos.id` |
| **Industrialização** | `Vasilhames` (`Vasilhames.jsx`) | `01_vasilhames` (`origem_modulo='INDUSTRIALIZACAO'`), `01_lista_producoes`, `01_cadastro_tanka`, `01_expedicao` | `01_vasilhames.composicao` (JSONB) referencia `op_number`, `production_id`, `lote`, `volume_atual` |
| **Industrialização** | `Tankagem` (`Tankagem.jsx`) | `01_cadastro_tanka`, `01_vasilhames`, `01_transbordos` | `01_vasilhames.placa` / `01_transbordos.origens/destinos` referenciam `01_cadastro_tanka.codigo` / `id` |
| **Industrialização** | `Transbordo` (`Transbordo.jsx`) | `01_transbordos` (`origem_modulo='INDUSTRIALIZACAO'`), `01_vasilhames`, `01_lista_producoes`, `01_config_operadores` | RPC `persist_transbordo_create` + `vasilhame_mutate_composicao` atualizando `01_vasilhames` origem/destino |
| **Industrialização** | `Saida` / `SaidaForm` / `SaidaView` | `t_saidas`, `01_expedicao`, `01_vasilhames`, `01_estoque_produtos`, `t_saida_leituras`, `t_agendamentos_carregamento` | `01_expedicao.vasilhame_id → 01_vasilhames.id`; `t_saidas.itens[].vasilhame_id → 01_vasilhames.id` (`tipo='ind_vasilhame'` / `ind_retorno_mp`) |
| **Industrialização** | `Validacao` (`Validacao.jsx`) | `01_estoque_produtos`, `01_transbordos`, `t_saidas`, `t_validacao_leituras` | RPC `aprovar_registro_validacao` |
| **Industrialização** | `Qualidade` (`ProducoesCQ`, `COA`, `Ensaios`, `ListaEnsaios`, `EquipamentosLab`) | `01_resultados_cq`, `01_cadastro_analises`, `01_cadastro_analises_metodologia`, `01_cadastro_equipamentoslab`, `01_lista_producoes` | `01_resultados_cq.production_id → 01_lista_producoes.id`; RPCs públicas `get_public_lot_info`, `get_public_coa_data` |
| **Industrialização** | `Inventario` / `InventarioConferencia` | `inventario`, `01_estoque_produtos`, `01_vasilhames` | Tabela `inventario` protegida/vazia (`0` linhas visíveis via anon) |
| **Industrialização** | `Programacao` (`Programacao.jsx`) | `ind_programacao_demanda`, `01_cadastro_produtos`, `01_clientes` | Planejamento semanal de demanda por cliente/produto |
| **Industrialização** | Portal Cliente (`TelaClientes`, `EstoqueCliente`, `ClienteEntradas`, `ClienteFiltracao`) | `01_estoque_produtos`, `01_vasilhames`, `t_filtracoes`, `01_clientes` | Filtro por `cliente_id` vinculado ao usuário |
| **Industrialização** | `Usuarios` / `Perfis` / `AcessoNegado` | `ind_lista_usuarios`, `perfis`, `perfil_permissoes`, `usuario_permissoes`, `perfil_auditoria`, `sessions` | `ind_lista_usuarios.perfil_id → perfis.id`; RPCs `login_user`, `validate_session`, `get_user_permissions`, `replace_user_permissions` |
| **Industrialização** | Consultas Públicas (`ConsultaPublica`, `ConsultaEquipamento`) | RPCs `get_public_lot_info`, `get_public_coa_data`, `get_public_raw_material_info`, `01_cadastro_equipamentoslab` | Acesso por `public_token` |
| **Transbordo** | `Dashboard` / `Home` | `01_estoque_produtos` (`ARMAZENAGEM`), `01_vasilhames` (`TRANSBORDO`), `01_transbordos`, `t_saidas`, `01_cadastro_tanka`, `01_estoque_ajuste` | Cálculo de KPIs em runtime via `estoqueSaldo.js` |
| **Transbordo** | `Entrada` (`Entrada.jsx`) | `01_estoque_produtos` (`ARMAZENAGEM` e `MATERIA_PRIMA`), `01_vasilhames`, `01_cadastro_produtos`, `01_clientes`, `01_cadastro_tanka` | Entrada `vasilhame` gera linha em `01_estoque_produtos` + `01_vasilhames`; `granel` gera `01_estoque_produtos` (`saldo_tanka`); `embalado` gera `01_estoque_produtos` (`saldo_embalado`) |
| **Transbordo** | `Estoque` (`Estoque.jsx`) + `EstoqueViewDialog` | `01_estoque_produtos`, `01_transbordos`, `t_saidas`, `01_vasilhames`, `01_estoque_ajuste`, `t_estoque_bloqueios`, `01_clientes` | Saldo recalculado em runtime por `computeEstoqueSaldo()` + `createEstoqueSaldoContext(..., ajustes, ...)` |
| **Transbordo** | `EstoqueEnvio` (`EstoqueEnvio.jsx`) | `01_estoque_produtos`, `01_transbordos`, `t_saidas`, `01_vasilhames`, `01_estoque_ajuste` | Envio/expedição a partir do estoque |
| **Transbordo** | `Vasilhames` (`Vasilhames.jsx`) | `01_vasilhames` (`origem_modulo='TRANSBORDO'`), `01_transbordos`, `t_saidas`, `01_estoque_produtos`, `01_cadastro_produtos`, `t_estoque_bloqueios` | Edição de lote chama `applyEditedLotesToComposicao()`; baixa no pátio chama `syncEstoqueSaldos()` |
| **Transbordo** | `Tankagem` (`Tankagem.jsx`) | `01_cadastro_tanka`, `01_transbordos`, `01_estoque_produtos`, `01_vasilhames`, `t_estoque_bloqueios` | Saldo da Tanka reconstruído por ledger `IN − OUT` sobre `01_transbordos` + `01_estoque_produtos` |
| **Transbordo** | `Transbordo` (`Transbordo.jsx`) | `01_transbordos` (`origem_modulo='TRANSBORDO'`), `01_estoque_produtos`, `01_vasilhames`, `01_cadastro_tanka`, `t_estoque_bloqueios`, `01_config_operadores` | RPC `persist_transbordo_create` + `ep_assert_origens_nao_bloqueadas` + atualização de `01_vasilhames.composicao` |
| **Transbordo** | `Saida` / `SaidaForm` / `SaidaView` | `t_saidas`, `01_vasilhames`, `01_estoque_produtos`, `01_transbordos`, `t_saida_leituras`, `t_agendamentos_carregamento` | Envio fiscal em `saidaFiscal.js` → `resolveEstoqueIdsFromSaidaConvencional` → `syncEstoqueSaldos()` (**`SaidaForm.jsx` omite `01_estoque_ajuste`**) |
| **Transbordo** | `Filtracao` (`Filtracao.jsx`) | `t_filtracoes`, `t_elementos_filtrantes`, `01_vasilhames`, `01_transbordos`, `01_cadastro_produtos` | Registro de filtração vinculado a tanque/transbordo |
| **Transbordo** | `Validacao` (`Validacao.jsx`) | `01_estoque_produtos`, `01_transbordos`, `t_saidas`, `t_validacao_leituras` | RPC `aprovar_registro_validacao` |
| **Transbordo** | `Cadastro` (`Cadastro.jsx`) | `01_cadastro_produtos`, `01_clientes`, `01_cadastro_tanka`, `t_elementos_filtrantes`, `01_config_operadores` | Cadastros-base do módulo |
| **Transbordo** | Consultas Públicas (`ConsultaPublicaEntrada`, `ConsultaPublicaProduto`) | RPC `get_public_entrada_info`, `01_estoque_produtos`, `01_cadastro_produtos` | Acesso por `public_token` |
| **Painel** | `Home` / `Dashboard` | RPC `painel_dashboard_transbordo`, `01_transbordos`, `01_lista_producoes`, `t_saidas`, `01_estoque_produtos`, `01_vasilhames` | Indicadores consolidados anuais/mensais |
| **Painel** | Comercial (`ReservarMaterial`, `SolicitacoesSaida`, `SolicitacaoSaidaForm`, `SolicitacaoSaidaView`, `Agendamentos`) | `t_material_reservas`, `t_saidas`, `t_agendamentos_carregamento`, `01_estoque_produtos`, `01_vasilhames`, `01_transbordos`, `01_estoque_ajuste`, `01_lista_producoes`, `01_receitas` | `t_material_reservas.estoque_id → 01_estoque_produtos.id`; `ReservarMaterial` carrega `01_estoque_ajuste` |
| **Painel** | Logística (`Carregamentos`, `Agendamentos`, `Recebimento`) | `t_agendamentos_carregamento`, `t_saidas`, `01_vasilhames`, `01_estoque_produtos`, `01_config_destinos`, `01_config_atraso` | `t_agendamentos_carregamento.saida_id → t_saidas.id` |
| **Painel** | Operacional (`Estoque`, `OrdemTransbordo`, `OrdemTransbordoRelatorio`, `QuitacaoOT`) | `01_estoque_produtos`, `01_vasilhames`, `01_transbordos`, `t_saidas`, `t_material_reservas`, `01_lista_producoes`, `01_receitas`, RPC `painel_quitacao_ot_list` | **BUG:** `Painel/operacional/Estoque.jsx:179` omite `01_estoque_ajuste`; **`quitacaoOt.js:624,816` consulta tabela removida `cadastro_produtos` (404)** |
| **Painel** | `Faturamento` / `FaturamentoVasilhames` | `01_config_tarifa`, `t_faturamento_tarifas_vasilhames`, `01_vasilhames`, `01_transbordos`, `t_saidas`, `01_estoque_produtos`, `01_clientes` | Cálculo de estadia/diárias de vasilhames e serviços por tarifa vigente |
| **Painel** | `Permissoes` / `Configuracao` (`Operadores`, `Misturadores`, `Destinos`, `Etiquetas`, `JustificativasAtraso`, `ChecklistExpedicao`) | `permissoes`, `perfis`, `perfil_permissoes`, `usuario_permissoes`, `01_config_operadores`, `01_config_misturadores`, `01_config_destinos`, `01_config_etiquetas`, `01_config_atraso` | Configurações globais dos 3 módulos |

---

## 3. INVENTÁRIO COMPLETO DE TABELAS NO BANCO DE PRODUÇÃO (43 TABELAS)

| # | Tabela | Registros em Produção | Prefixo / Status | Observações de Integridade / RLS |
|---|---|---:|---|---|
| 1 | `01_estoque_produtos` | **963** | Unificada (595 `ARMAZENAGEM`, 368 `MATERIA_PRIMA`) | RLS permissivo (`anon` lê tudo); 47 saldos divergem do motor; 102 MP ativas com `produto_id NULL` |
| 2 | `01_vasilhames` | **1.986** | Unificada (1.316 `TRANSBORDO`, 670 `INDUSTRIALIZACAO`) | RLS `allow_all_01_vasilhames`; 736 fatias sem `estoque_id` válido; 10 com composição 2× |
| 3 | `01_transbordos` | **605** | Unificada (569 `TRANSBORDO`, 36 `INDUSTRIALIZACAO`) | RLS `allow_all_01_transbordos`; 16 com `produto_id NULL`; balanço IN=OUT íntegro |
| 4 | `01_expedicao` | **72** | Unificada (`INDUSTRIALIZACAO`) | RLS `allow_all_01_expedicao`; 0 `vasilhame_id` órfãos |
| 5 | `01_lista_producoes` | **347** | Unificada (339 Finalizado, 6 Cancelado, 2 Aguardando) | RLS `allow_all_01_lista_producoes` |
| 6 | `01_cadastro_pedidos_ind` | **91** | Unificada (87 Finalizado, 3 Pendente, 1 Em produção) | Legível via `anon` |
| 7 | `01_cadastro_produtos` | **311** | Unificada | Tabela oficial; `quitacaoOt.js` ainda chama `cadastro_produtos` (404) |
| 8 | `01_clientes` | **15** | Unificada | Legível via `anon` |
| 9 | `01_cadastro_tanka` | **65** | Unificada | 2 Tankas (`34` e `36`) acima da capacidade no balanço IN−OUT |
| 10 | `01_receitas` | **103** | Unificada | Legível via `anon` |
| 11 | `01_resultados_cq` | **1.486** | Unificada | Legível via `anon` |
| 12 | `01_cadastro_analises` | **114** | Unificada | Legível via `anon` |
| 13 | `01_cadastro_analises_metodologia` | **16** | Unificada | Legível via `anon` |
| 14 | `01_cadastro_equipamentoslab` | **22** | Unificada | Legível via `anon` |
| 15 | `01_checklist_op` | **0** | Unificada | Vazia em produção |
| 16 | `01_estoque_ajuste` | **12** | Unificada (ajustes manuais de estoque) | **Ignorada por `syncEstoqueSaldos()`, `Painel/Estoque` e `SaidaForm`** |
| 17 | `01_config_tarifa` | **1** | Unificada | Configuração de tarifa geral |
| 18 | `01_config_operadores` | **13** | Unificada | Operadores |
| 19 | `01_config_destinos` | **18** | Unificada | Destinos de carregamento |
| 20 | `01_config_atraso` | **5** | Unificada | Justificativas de atraso |
| 21 | `01_config_misturadores` | **7** | Unificada | Misturadores |
| 22 | `01_config_etiquetas` | **25** | Unificada | Configurações de etiquetas |
| 23 | `t_saidas` | **388** | Ativa (381 `enviado_fiscal`, 4 `cancelado`, 3 `aguardando`) | 1.488 itens; 4 vasilhames em 2 saídas; 1 cancelada com `enviado_ao_fiscal=true`; 4 `vasilhame_id` órfãos |
| 24 | `t_agendamentos_carregamento` | **366** | Ativa (350 concluído, 13 agendado, 3 cancelado) | 0 concluídos sem `saida_id`; 0 `saida_id` órfãos |
| 25 | `t_material_reservas` | **395** | Ativa (241 ativa, 154 removida) | 0 reservas ativas acima do saldo |
| 26 | `t_estoque_bloqueios` | **15** | Ativa (10 `ativo=true`) | 3 lotes `bloqueado=true` sem registro ativo; 2 registros `"teste"` em produção |
| 27 | `t_filtracoes` | **256** | Ativa | Legível via `anon` |
| 28 | `t_elementos_filtrantes` | **6** | Ativa | Legível via `anon` |
| 29 | `t_descontaminacoes` | **0** | Ativa | Vazia em produção |
| 30 | `t_saida_leituras` | **439** | Ativa | 0 `saida_id` órfãos |
| 31 | `t_validacao_leituras` | **203** | Ativa | Registros de leitura/validação |
| 32 | `t_faturamento_tarifas_vasilhames` | **1** | Ativa | **Vigência `2026-02-01` a `2026-02-01` (1 dia)** |
| 33 | `ind_lista_usuarios` | **24** | Ativa (24 ativos) | **CRÍTICO: expõe `senha` em texto puro e `senha_hash` via `anon`!** |
| 34 | `ind_retornos_perdas` | **66** | Ativa (38 Retorno MP Não Aplicada, 28 Perda em Processo) | Legível via `anon` |
| 35 | `ind_programacao_demanda` | **38** | Ativa | Legível via `anon` |
| 36 | `t_transbordos` | **562** | **LEGADA** (drop pendente — script `088`) | Dados migrados para `01_transbordos`, tabela ainda existe em produção |
| 37 | `ind_transbordo_ind` | **107** | **LEGADA** (drop pendente — script `088`) | Dados migrados para `01_transbordos`, tabela ainda existe em produção |
| 38–43 | `sessions`, `perfis`, `perfil_permissoes`, `usuario_permissoes`, `perfil_auditoria`, `inventario`, `t_composicao_cargas` | **0 visíveis** | Protegidas por RLS / vazias | Retornam `*/0` para `anon` (proteção RLS efetiva nas tabelas de permissão/sessão) |

---

## 4. OPERAÇÕES MULTI-TABELA E CAMINHOS DE PERSISTÊNCIA

| Operação | Tabelas Afetadas Simultaneamente | Mecanismo / Atomicidade | Risco Detectado na Auditoria |
|---|---|---|---|
| **Entrada de Produto (Transbordo)** | `01_estoque_produtos` + (se `vasilhame`) `01_vasilhames` | Múltiplas chamadas REST no frontend (`Entrada.jsx` / `estoqueProdutos.js`), **sem transação única** | Pode criar entrada sem vasilhame ou vice-versa; reconciliado tardiamente por `reconcileVasilhamesFromEntradas` ao abrir a tela de Estoque |
| **Entrada de MP (Industrialização)** | `01_estoque_produtos` (`MATERIA_PRIMA`) | REST frontend (`rowFromMp`) | **Omite `produto_id`** (102 registros ativos com `produto_id NULL`) |
| **Transbordo (OP de Transbordo)** | `01_transbordos` + `01_vasilhames` (origem e destino) + `01_estoque_produtos` (indireto) | RPC `persist_transbordo_create` cria `01_transbordos`; mutação de vasilhames e `syncEstoqueSaldos` rodam em chamadas separadas no cliente | Falha parcial deixa Tanka/Vasilhame dessincronizado; destino oriundo de Tanka grava `estoque_id = tanka_uuid` ou `null` na `composicao` |
| **Produção (OP Industrialização)** | `01_lista_producoes` + `01_estoque_produtos` (consumo MP via RPC `adjust_raw_material_stock`) + `01_vasilhames` (geração PA) + `ind_retornos_perdas` | Consumo de MP é atômico por lote via RPC; criação de PA e atualização de OP são chamadas separadas | PA criado sem `produto_id` (44/44 ativos com `produto_id NULL`); retornos/perdas podem divergir se editados fora da RPC |
| **Alteração Manual de Lote (Vasilhames)** | `01_vasilhames` (apenas) | Transbordo: `applyEditedLotesToComposicao` + `update`; Ind.: `update({ lote })` no cabeçalho | **Não grava `lote_original` nem histórico**; Ind. dessincroniza `header.lote` vs `composicao`; Transbordo pode criar fatia sem `estoque_id` |
| **Saída / Envio Fiscal (Transbordo)** | `t_saidas` + `01_vasilhames` (`status='Expedido'`, `data_saida`) + `01_estoque_produtos` (`saldo_final` via `syncEstoqueSaldos`) + `t_agendamentos_carregamento` | Orquestrado no cliente por `saidaFiscal.js` (**não transacional**) | `resolveEstoqueIdsFromSaidaConvencional` falha em cadeias de Tanka → `saldo_final` fica congelado no banco (ghost stock); `syncEstoqueSaldos` sobrescreve `01_estoque_ajuste` e não atualiza `saldo_embalado/tanque/tanka` |
| **Bloqueio / Desbloqueio Granular de Lote** | `t_estoque_bloqueios` + `01_estoque_produtos.bloqueado` | RPCs `ep_bloquear_saldo_lote` / `ep_desbloquear_saldo_lote` (`089_bloqueio_saldo_granular.sql`) — **transacional e validado por admin** | Bloqueios legados pré-migration 089 ficaram dessincronizados (`bloqueado=true` sem registro `ativo=true` em `t_estoque_bloqueios`) |
| **Ajuste Manual de Estoque** | `01_estoque_ajuste` (apenas) | `INSERT` em `01_estoque_ajuste` sem trigger para `01_estoque_produtos` | Próximo `syncEstoqueSaldos()` ignora `01_estoque_ajuste` e reverte o saldo persistido no banco |

---

## 5. FUNÇÕES RPC, TRIGGERS E VIEWS PRINCIPAIS MAPEADAS

- **RPCs de Estoque & Bloqueio:** `adjust_raw_material_stock`, `ep_transferir_modalidade`, `ep_baixar_saldo`, `ep_bloquear_saldo_lote`, `ep_desbloquear_saldo_lote`, `ep_listar_bloqueios_ativos`, `ep_assert_lotes_disponiveis`, `ep_assert_origens_nao_bloqueadas`, `t_fisico_embalado`.
- **RPCs de Transbordo, Vasilhames & Painel:** `persist_transbordo_create`, `vasilhame_mutate_composicao`, `aprovar_registro_validacao`, `painel_dashboard_transbordo`, `painel_quitacao_ot_list`.
- **RPCs de Auth, RBAC & Consultas Públicas:** `login_user`, `validate_session`, `get_user_permissions`, `replace_user_permissions`, `grant_default_user_permissions`, `get_public_entrada_info`, `get_public_raw_material_info`, `get_public_lot_info`, `get_public_coa_data`.
- **Triggers Principais:** `trg_01_transbordos_assign_codigo`, `trg_01_expedicao_assign_codigo`, `trg_01_transbordos_updated_at`, `trg_01_expedicao_updated_at`, `trg_01_vasilhames_set_updated_at`, `trg_ind_assign_op_number`, `trg_require_operational_checklist`, `trg_grant_default_user_permissions`.
- **Views de Compatibilidade (legado → unificado):** `ep_estoque`, `ep_mp`, `ep_entradas` (com triggers `INSTEAD OF INSERT/UPDATE/DELETE` definidos em `061`–`064`).
