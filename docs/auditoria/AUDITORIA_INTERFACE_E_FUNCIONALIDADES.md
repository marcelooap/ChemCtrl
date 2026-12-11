# AUDITORIA DE INTERFACE, CONSISTÊNCIA UI × BANCO E PERMISSÕES

**Data:** 11/12/2026 | **Escopo:** Comparativo Interface × Supabase (Seção 16), Auditoria Funcional (Seção 17) e Usuários/Perfis/Permissões (Seção 18).

---

## 1. CONSISTÊNCIA ENTRE INTERFACE E SUPABASE — DIVERGÊNCIAS COMPROVADAS (SEÇÃO 16)

### 1.1. Divergências entre Telas Diferentes do Próprio ChemCtrl (Mesmo Produto, Saldos Diferentes!)

A análise dos chamadores de `createEstoqueSaldoContext(...)` em todo o código-fonte comprovou que **duas telas operacionais omitem `01_estoque_ajuste` (passando `[]`)**, enquanto outras duas carregam os ajustes corretamente:

| Tela / Serviço | Arquivo e Linha | Carrega `01_estoque_ajuste`? | Saldo Exibido: `METILDIETANOLAMINA - IBC 1000 L` | Saldo Exibido: `BACTIRAM 3000` | Saldo Exibido: `BACTIREP THPS 75` |
|---|---|---|---:|---:|---:|
| **Transbordo → Estoque** | `src/modules/transbordo/pages/Estoque.jsx:236` | **SIM** | **14.999 kg** | **9.901 kg** | **8.000 L** |
| **Transbordo → Estoque Envio** | `src/modules/transbordo/pages/EstoqueEnvio.jsx:291` | **SIM** | **14.999 kg** | **9.901 kg** | **8.000 L** |
| **Transbordo → Modal Detalhe Estoque** | `src/modules/transbordo/components/estoque/EstoqueViewDialog.jsx:341` | **SIM** | **14.999 kg** | **9.901 kg** | **8.000 L** |
| **Painel → Comercial → Reservar Material** | `src/modules/painel/pages/comercial/ReservarMaterial.jsx:94` | **SIM** | **14.999 kg** | **9.901 kg** | **8.000 L** |
| **Painel → Operacional → Estoque** | `src/modules/painel/pages/operacional/Estoque.jsx:179` | **NÃO (`[]`)** | **29.998 kg** *(+14.999!)* | **14.849 kg** *(+4.948!)* | **8.429 L** *(+429!)* |
| **Transbordo → Nova/Editar Saída (`SaidaForm`)** | `src/modules/transbordo/pages/SaidaForm.jsx:332` | **NÃO (`[]`)** | **29.998 kg** *(+14.999!)* | **14.849 kg** *(+4.948!)* | **8.429 L** *(+429!)* |
| **Banco (`01_estoque_produtos.saldo_final` via `syncEstoqueSaldos`)** | `src/modules/transbordo/lib/estoqueSaldo.js:4250` | **NÃO (`options.ajustesManuais \|\| []`)** | **29.998 kg** *(+14.999!)* | **14.849 kg** *(+4.948!)* | **8.429 L** *(+429!)* |

### 1.2. Quadro Consolidado Interface × Banco × Valor Real Independente

| Informação | Interface (`Transbordo → Estoque`) | Interface (`Painel → Operacional → Estoque`) | Banco (`01_estoque_produtos`) | Valor Real Independente | Divergência Máxima |
|---|---:|---:|---:|---:|---:|
| Saldo `METANOL` | 38.196,49 kg | *(granel filtrado)* | **114.867,94 kg** | 35.820,3–39.863,8 kg | **+76.671 kg no banco** |
| Saldo `SCAVENREP O2BS` | 73.591,90 L | *(granel filtrado)* | **113.667,85 L** | 69.849,3 L | **+43.818 L no banco** |
| Saldo `PROSOLV SI 9081` | **49.453,95 kg** *(WT)* | *(granel filtrado)* | **74.784,13 kg** | **58.076–58.080 kg** | **+16.704 kg (DB) / -8.622 kg (UI)** |
| Saldo `REPCLEAN` (`E813` + `E814`) | **30.000 L** | *(granel filtrado)* | **0 L** | **30.000 L** *(Tanka 34/32)* | **-30.000 L zerados no banco** |
| Saldo `PROSOLV EB 7156` | 82.720,00 kg | *(granel filtrado)* | **77.570,00 kg** | **82.720,7 kg** | **-5.150 kg no banco** |
| Saldo `METILDIETANOLAMINA - IBC 1000 L` | 14.999 kg | **29.998 kg** | **29.998 kg** | **14.999 kg** | **+14.999 kg (Painel/SaidaForm/DB)** |
| Tanque `14928-8` (`RO SC F656` — Ind.) | 355 L *(cabeçalho)* vs 5.000 L *(comp.)* | — | `vol=355` / `comp=5000` | Inconsistente | **-4.645 L** |
| Classificação `produto_filtrado` (Quitação OT) | Sempre **`false`** | — | `01_cadastro_produtos.filtrado` | Produtos filtrados reais | **100% omitido (HTTP 404 em `cadastro_produtos`)** |
| Filtro por tipo de embalagem IBC | Fragmentado em 2 opções | Fragmentado | `'IBC - 1.000 L'` vs `'IBC – 1.000 L'` | 1 tipo padronizado | 9 vs 14 registros separados |

---

## 2. CONSULTAS QUEBRADAS, CACHE E PROBLEMAS FUNCIONAIS DETECTADOS NO CÓDIGO (SEÇÃO 17)

1. **Consulta HTTP 404 silenciada em `src/modules/painel/lib/quitacaoOt.js:624` e `:816`:**
   - Executa `.from('cadastro_produtos')` (tabela removida na migração `01_*`) dentro de `try { ... } catch { /* ignore */ }`.
   - Gera erro HTTP `404` na rede/console ao abrir **Painel → Operacional → Quitação de OT** e silencia o erro, retornando `produto_filtrado = false` para todas as OTs.
2. **Efeito colateral de escrita oculto ao abrir a tela de Estoque (`src/modules/transbordo/pages/Estoque.jsx:201`):**
   - Ao abrir `Transbordo → Estoque`, o `loadData` chama `reconcileVasilhamesFromEntradas(...)`, que pode disparar `INSERT`/`UPDATE` silencioso em `01_vasilhames` apenas por abrir a tela de listagem. Operações de visualização não devem executar mutações automáticas sem controle transacional/auditoria.
3. **Cache `stale-while-revalidate` em `Transbordo → Estoque` (`Estoque.jsx:240-250`):**
   - A primeira pintura em cache usa `ajustesManuais` já em memória (que podem estar vazios na montagem inicial), causando *flash* transitório de saldos pré-ajuste até o retorno da revalidação de rede.
4. **Edição manual de lote na Industrialização (`src/modules/industrializacao/pages/Vasilhames.jsx:935`):**
   - Edita somente `editing.lot` e `editing.volume` no cabeçalho do registro sem recalcular nem sincronizar `composicao`, origem direta dos 59 lotes dessincronizados e da divergência de `-4.645 L` em `14928-8`.
5. **Restrição de navegação ao vivo nesta auditoria:**
   - O servidor local Vite (`http://localhost:5173`) foi encerrado durante a checagem de browser (retornando `ERR_CONNECTION_REFUSED`), e não há sessão autenticada ativa no navegador (e, pelas regras de segurança, não é permitido autenticar usando credenciais de terceiros nem alterar sessões). Portanto, a auditoria funcional de interface foi realizada integralmente via **inspeção estática das 78 páginas + simulação fiel dos engines de cálculo sobre 100% dos dados reais de produção**. As verificações visuais/interativas que exigem sessão autenticada estão registradas em `FUNCIONALIDADES_NAO_TESTADAS.md`.

---

## 3. AUDITORIA DE USUÁRIOS, PERFIS, PERMISSÕES E SEGURANÇA (SEÇÃO 18)

### 3.1. Inventário de Usuários e Perfis
- **Usuários ativos em `ind_lista_usuarios`:** **24 usuários** ativos distribuídos nos perfis `Administrador`, `Supervisor`, `Operacional`, `Comercial`, `Visualização` e `Cliente`.
- **Proteção no Frontend (`React Router`):**
  - `AdminRoute`, `ModuleAccessRoute` e `ScreenAccessRoute` restringem adequadamente a navegação na SPA conforme permissões carregadas por `validate_session` / `get_user_permissions`.
- **Proteção no Backend (Supabase / PostgreSQL):**
  - **O que ESTÁ protegido corretamente:**
    - Tabelas `sessions`, `perfis`, `perfil_permissoes`, `usuario_permissoes`, `perfil_auditoria` retornam `0` linhas para `anon` (RLS efetivo; gestão restrita a RPCs `SECURITY DEFINER`).
    - RPCs de bloqueio granular (`089_bloqueio_saldo_granular.sql`: `ep_bloquear_saldo_lote`, `ep_desbloquear_saldo_lote`) validam explicitamente se a sessão pertence a um `Administrador` (`_require_admin_bloqueio_lote()`).
  - **FALHAS CRÍTICAS de controle de acesso no Backend (`AUD-CRIT-01`):**
    1. **`ind_lista_usuarios` totalmente exposta via `anon` key:** qualquer requisição `GET /rest/v1/ind_lista_usuarios?select=*` **sem** `x-session-id` retorna todos os 24 usuários com **`senha` em texto puro** e **`senha_hash`**.
    2. **Políticas RLS `allow_all_*` / `USING (true) WITH CHECK (true)` em todas as tabelas operacionais (`01_estoque_produtos`, `01_vasilhames`, `01_transbordos`, `01_expedicao`, `01_lista_producoes`, `t_saidas`, `01_clientes`, `t_estoque_bloqueios`, etc.):** o controle de permissão de leitura, criação, edição e exclusão entre perfis (`Administrador`, `Supervisor`, `Operacional`, `Visualização`, `Cliente`) existe **apenas no frontend**. Qualquer usuário autenticado (ou mesmo um cliente não autenticado com a `anon` key do bundle) pode contornar a interface e executar operações não autorizadas diretamente contra a API REST do Supabase.
    3. **Isolamento multi-cliente (Portal do Cliente):** o filtro por `cliente_id` é aplicado na query do frontend, não em RLS do banco — um usuário com perfil `Cliente` pode ler dados de outros clientes consultando diretamente a API PostgREST.
