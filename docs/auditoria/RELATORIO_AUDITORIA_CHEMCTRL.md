# RELATÓRIO DE AUDITORIA GERAL — CHEMCTRL

**Data da Auditoria:** 11 de dezembro de 2026  
**Escopo:** Auditoria técnica, funcional, operacional e forense de banco de dados (100% SOMENTE LEITURA)  
**Repositório / Branch:** `main` (`HEAD` = `2ca300a`) — com alterações locais não commitadas preservadas intactas  
**Projeto Supabase Auditado:** `https://cpzibnwytukcgxeamfhp.supabase.co` (projeto unificado)  
**Modo de Execução:** Estritamente `READ-ONLY` no banco de produção e sem alterações em código-fonte, dependências ou configurações.

---

## 1. RESPOSTA DIRETA À PERGUNTA CENTRAL DA AUDITORIA

> **Pergunta central:** *O ChemCtrl consegue demonstrar exatamente de onde veio cada quantidade de produto, onde ela está armazenada, quais movimentações sofreu e de qual registro de origem foi realizada cada baixa?*

### **Veredito: NÃO DE FORMA ÍNTEGRA E CONSISTENTE EM TODOS OS FLUXOS.**

Embora o sistema apresente **boa integridade estrutural em seus cadastros-base** (zero saldos negativos, zero divergências de balanço de massa nos registros de `01_transbordos`, zero reservas ativas acima do saldo, 94% de reconciliação exata nas matérias-primas da Industrialização e 0 registros órfãos em `01_expedicao`), **a rastreabilidade de origem e a consistência entre banco de dados e interface estão comprometidas em pontos críticos do módulo Transbordo e em interfaces compartilhadas com o Painel**:

1. **Divergência severa entre o saldo persistido no banco (`01_estoque_produtos.saldo_final`) e o saldo físico/calculado:** 47 de 595 lotes de `ARMAZENAGEM` (42 na `HEAD` `2ca300a`) apresentam divergência — incluindo **estoques fantasmas massivos no banco** (`METANOL` com **+76.671 kg** a mais no banco; `SCAVENREP O2BS` com **+43.818 L**; `PROSOLV SI 9081` com **+16.704 kg**; `SISBRAX SCAVE O-39` com **+11.700 kg**) e **estoques zerados indevidamente no banco** (`REPCLEAN` `E813` e `E814` com **30.000 L fisicamente em TANKA 34/32**, porém com `saldo_final = 0` no banco).
2. **Quebra da cadeia de origem nas composições de vasilhames (`01_vasilhames.composicao`):** das **1.592 fatias** de composição de vasilhames do Transbordo, **736 (46,2%)** não apontam para um registro válido de `01_estoque_produtos` — sendo **354** apontando para o UUID da Tanka (`01_cadastro_tanka.id`), **366** com `estoque_id = NULL` e **16** com `estoque_id` órfão. Quando o lote é originado de Tanka ou editado manualmente, o vínculo com a entrada original se perde no registro do vasilhame e depende exclusivamente de reconstrução heurística FIFO em memória (`computeEstoqueSaldo`).
3. **Alteração manual do número de lote sobrescreve a identificação sem histórico:** em **341 vasilhames** do Transbordo (`lote_manual = true`), a função `applyEditedLotesToComposicao` substitui `composicao[].lote` sem gravar `lote_original` nem log de auditoria; **46 origens de estoque** circulam sob 2 a 5 números de lote diferentes e existem **115 números de lote compartilhados** por origens distintas. Na Industrialização, **59 vasilhames** tiveram o lote do cabeçalho editado sem atualizar `composicao`.
4. **Inconsistência entre telas do próprio sistema para o mesmo produto:** `Painel → Operacional → Estoque` e `Transbordo → SaidaForm` não carregam `01_estoque_ajuste` (passam `[]`), exibindo saldos até **+14.999 kg** maiores do que `Transbordo → Estoque` e `Painel → Comercial → Reservar Material` — e `syncEstoqueSaldos()` reverte os ajustes manuais no banco toda vez que executa.
5. **Exposição pública crítica de credenciais e dados operacionais:** a tabela `ind_lista_usuarios` (24 usuários, incluindo **senhas em texto puro** na coluna `senha` e `senha_hash`) e todas as tabelas operacionais `01_*` e `t_*` estão acessíveis via chave pública `anon` sem autenticação de sessão.

---

## 2. RESUMO EXECUTIVO QUANTITATIVO

| Indicador da Auditoria | Quantidade | Observação |
|---|---:|---|
| **Módulos mapeados** | **3** (+1 infraestrutura compartilhada) | Industrialização, Transbordo (ChemFlow), Painel Corporativo (+ rotas públicas/auth) |
| **Telas / páginas mapeadas no código** | **78 páginas** (80 arquivos em `src/modules/*/pages`) | Industrialização: 29 \| Transbordo: 14 \| Painel: 35 |
| **Telas verificadas (código + dados + consultas)** | **78** (estático + reconciliação de dados reais) | Navegação autenticada ao vivo bloqueada por ausência de sessão ativa e dev server local encerrado durante a checagem (ver `FUNCIONALIDADES_NAO_TESTADAS.md`) |
| **Tabelas investigadas no Supabase** | **43 tabelas** (36 com dados + 7 vazias/protegidas) | Inspeção integral (100% dos registros) de todas as tabelas operacionais |
| **Registros operacionais analisados** | **~8.240 registros** (100% integral) | 963 estoques, 1.986 vasilhames, 605 transbordos, 388 saídas (1.488 itens), 366 agendamentos, 395 reservas, 347 produções, 91 pedidos, 72 expedições, 1.486 resultados CQ, 439 leituras saída, 256 filtrações, 203 validações, 66 retornos/perdas, 15 bloqueios, 12 ajustes + cadastros |
| **Movimentações rastreadas de ponta a ponta** | **1.488 itens de saída + 605 transbordos + 347 OPs + 963 entradas/lotes** | Reconstrução integral + casos forenses detalhados (multi-lote, Tanka, lote manual, saída duplicada) |
| **Verificações aprovadas (sem inconsistência)** | **19 blocos** | Saldos negativos = 0; consistência interna `saldo_inicial - saldo_final == saldo_baixado`; integridade `sum(origens) == sum(destinos)` em `01_transbordos`; 0 reservas acima do saldo; 0 órfãos em `01_expedicao` / `t_agendamentos_carregamento` / `t_saida_leituras`; 267 registros com `produto_id IS NULL` e `saldo <= 0` conformes à regra; etc. |
| **Inconsistências encontradas** | **19 ocorrências classificadas** | **9 Críticas**, **7 Altas**, **3 Médias** (0 apenas cosméticas incluídas como bloqueantes) |
| **Verificações inconclusivas / não testáveis em produção** | **14 fluxos mutáveis + navegação autenticada ao vivo** | Fluxos que exigem `INSERT`/`UPDATE`/`DELETE` ou autenticação interativa em produção (detalhados em `FUNCIONALIDADES_NAO_TESTADAS.md`) |

---

## 3. QUADRO-RESUMO DAS INCONSISTÊNCIAS ENCONTRADAS

| Código | Gravidade | Módulo | Resumo da Inconsistência |
|---|---|---|---|
| **AUD-CRIT-01** | **CRÍTICA** | Segurança / Auth | Exposição pública via `anon` key de `ind_lista_usuarios` (24 usuários com **`senha` em texto puro** e `senha_hash`) e leitura irrestrita de tabelas operacionais `01_*` e `t_*` (`allow_all_*`). |
| **AUD-CRIT-02** | **CRÍTICA** | Transbordo / Banco | **47 de 595** lotes `ARMAZENAGEM` (42 na `HEAD`) divergem entre `01_estoque_produtos.saldo_final` e o saldo calculado/físico (ex.: `METANOL` +76.671 kg fantasma; `SCAVENREP O2BS` +43.818 L; `REPCLEAN` `E813/E814` -30.000 L zerados em Tanka). |
| **AUD-CRIT-03** | **CRÍTICA** | Transbordo / Painel | `syncEstoqueSaldos()`, `Painel/operacional/Estoque.jsx` e `SaidaForm.jsx` **não carregam `01_estoque_ajuste`** (passam `[]`), revertendo 9 ajustes manuais no banco e exibindo saldos diferentes entre telas (até +14.999 kg em `METILDIETANOLAMINA`). |
| **AUD-CRIT-04** | **CRÍTICA** | Transbordo | **736 de 1.592 fatias (46,2%)** em `01_vasilhames.composicao` não referenciam um `01_estoque_produtos` válido (**354** gravam UUID da Tanka, **366** têm `estoque_id = NULL`, **16** são órfãos). |
| **AUD-CRIT-05** | **CRÍTICA** | Transbordo / Ind. | Alteração manual do lote sobrescreve `lote` sem preservar `lote_original` nem histórico (**341** vasilhames Transbordo com `lote_manual=true`; **46** origens sob 2–5 lotes distintos; **59** vasilhames Ind. com `header.lote != composicao.lote`; **115** lotes compartilhados entre origens distintas). |
| **AUD-CRIT-06** | **CRÍTICA** | Transbordo | **10 vasilhames** expedidos possuem `sum(composicao)` equivalente a **2× o volume do tanque** (ex.: `REPCLEAN` `889–892` `5.000 L` vs `10.000 L`; `METANOL` `1493–1495` `5.000 L` vs `10.000 L`), por concatenação duplicada de transbordos antigos. |
| **AUD-CRIT-07** | **CRÍTICA** | Industrialização | Vasilhame ativo `No Pátio` **`14928-8`** (`id_registro: 1705`) apresenta `volume = 355 L` vs `composicao = 5.000 L` (**-4.645 L**); **`TANKA 38`** possui **2 registros simultâneos `No Pátio` com produtos distintos** (`ÁCIDO ACÉTICO GLACIAL` e `SISBRAX ACE 75`); `TANKA 41` possui registro zerado mantido `No Pátio`. |
| **AUD-CRIT-08** | **CRÍTICA** | Transbordo | **4 vasilhames** constam expedidos em **DUAS saídas `enviado_fiscal` distintas** em `t_saidas` (`S027` + `S288`/`30997d81`/`c5a84a54` para 3 tanques de `REPCLEAN` de 5.350 kg; `S354` + `24a4319f` para `13062-3` `IDOS 143 AGA`), incluindo saída `S027` datada 1 mês antes da criação do vasilhame. |
| **AUD-CRIT-09** | **CRÍTICA** | Transbordo / Banco | **102 lotes `ARMAZENAGEM`** possuem distribuição `saldo_embalado / saldo_tanque / saldo_tanka` obsoleta/incorreta no banco (mesmo quando `saldo_final` bate), pois `syncEstoqueSaldos()` só persiste `saldo_final`; 2 lotes positivos (`E271` 11.500,3 kg; `E324` 3.428 kg) resultam em `emb=0, tq=0, tk=0` (saldo ilocalizável). |
| **AUD-HIGH-01** | **ALTA** | Transbordo | Saída cancelada **`S307`** (`METANOL`) mantém `enviado_ao_fiscal = true` e seus 3 vasilhames (`1373`, `1374`, `1378`) ficaram como `Expedido`, causando duplicação de fatias `T424` na reentrada `E691`. |
| **AUD-HIGH-02** | **ALTA** | Transbordo | **4 itens** em saídas `enviado_fiscal` referenciam `vasilhame_id` inexistente/órfão (`183a9b16-...` em 3 itens; `da6c3c06-...` em 1 item). |
| **AUD-HIGH-03** | **ALTA** | Transbordo / Ind. | **2 Tankas** excedem a capacidade física no balanço `IN − OUT` de `01_transbordos`: **`TANKA 34`** (`REPCLEAN`, cap. 25.000 L → saldo `27.561,79 L`, **+2.562 L**) e **`TANKA 36`** (`SISBRAX ACE 75`, cap. 26.000 L → saldo `38.844 L`, **+12.844 L**, por saídas via `01_expedicao` não abatidas no ledger de tanka). |
| **AUD-HIGH-04** | **ALTA** | Painel | `src/modules/painel/lib/quitacaoOt.js:624,816` consulta tabela removida `.from('cadastro_produtos')` (**HTTP 404** silenciado por `try/catch`), fazendo `produto_filtrado` retornar sempre `false` na Quitação de OT. |
| **AUD-HIGH-05** | **ALTA** | Industrialização | **102 registros ativos** de `MATERIA_PRIMA` (`saldo_final > 0`) em `01_estoque_produtos` possuem `produto_id = NULL` (100 têm correspondência exata em `01_cadastro_produtos`); **todos os 44 vasilhames ativos** da Industrialização `No Pátio` e **16 registros** de `01_transbordos` têm `produto_id = NULL`. |
| **AUD-HIGH-06** | **ALTA** | Industrialização | **22 de 368** lotes de `MATERIA_PRIMA` divergem do balanço `saldo_inicial - consumos(OP) - retornos/perdas` (ex.: `ÁGUA` `id=141` consumiu 682.098 kg sobre entrada única de 100.000 kg; 21 MPs históricas ajustadas sem registro); 2 lotes contêm caracteres de controle/espaços (`"\tH171Q94003"`, `"H171QBA009 "`). |
| **AUD-HIGH-07** | **ALTA** | Transbordo / Ind. | **3 lotes bloqueados** (`01_estoque_produtos.bloqueado = true`: `id=320`, `798`, `644`) estão dessincronizados com `t_estoque_bloqueios` (`ativo = false`, `quantidade_bloqueada = null`); bloqueio ativo `E266` (`id=39`) tem diferença de `0,5 kg` (`39.479,5` vs `39.480`); existem **2 registros de teste** (`motivo: "teste"`) em produção para `E814`. |
| **AUD-MED-01** | **MÉDIA** | Painel / Faturamento | Tabela de tarifas `t_faturamento_tarifas_vasilhames` possui única linha com vigência `2026-02-01` a `2026-02-01` (janela de 1 dia), deixando datas posteriores sem tarifa ativa vigente. |
| **AUD-MED-02** | **MÉDIA** | Transbordo / Ind. | Inconsistência ortográfica em `01_vasilhames.tipo`: `'IBC - 1.000 L'` (hífen ASCII, 9 registros) vs `'IBC – 1.000 L'` (en-dash Unicode `U+2013`, 14 registros), fragmentando filtros e agrupamentos. |
| **AUD-MED-03** | **MÉDIA** | Banco / Legado | Tabelas legadas `t_transbordos` (562 linhas) e `ind_transbordo_ind` (107 linhas) permanecem ativas em produção (`088_drop_legacy_transbordo_tables.sql` pendente); **167 vasilhames** da Industrialização não possuem `composicao` preenchida; **divergência de 6 lotes** introduzida nas alterações locais não commitadas do Working Tree (`estoqueSaldo.js`, ex.: `E809` de `18.250` na `HEAD` para `15.375` no WT). |

---

## 4. ÁREAS CONSISTENTES (VERIFICAÇÕES APROVADAS)

- **Ausência total de saldos negativos:** 0 registros negativos em `01_estoque_produtos` (963 linhas) e `01_vasilhames` (1.986 linhas).
- **Invariantes internos de `01_estoque_produtos`:** 100% dos 963 registros cumprem `saldo_embalado + saldo_tanque + saldo_tanka == saldo_final`, `saldo_inicial - saldo_final == saldo_baixado`, 100% com `validacao = 'VALIDADO'`, 0 `legacy_estoque_id` duplicados e 0 `produto_id` órfãos.
- **Regra operacional `produto_id IS NULL` com `saldo <= 0`:** os **267 registros** com `produto_id IS NULL` e `saldo_final <= 0` estão **100% conformes** à regra de integridade do ChemCtrl e não foram tratados como erro.
- **Conservação de massa/volume em `01_transbordos`:** 0 divergências entre `sum(origens)` e `sum(destinos)` nos 605 transbordos; 0 `cliente_id` nulos.
- **Integridade referencial em tabelas periféricas:** 0 registros órfãos em `01_expedicao` (72 linhas), `t_agendamentos_carregamento` (366 linhas; 0 concluídos sem `saida_id`), `t_saida_leituras` (439 linhas), `01_resultados_cq` (1.486 linhas).
- **Reservas de material (`t_material_reservas`):** 241 reservas ativas e 154 removidas; **0 reservas ativas** excedem o `saldo_final` do lote correspondente.
- **Peso × Volume em `01_vasilhames`:** 0 divergências superiores a 2% entre `peso_liquido` e `volume * densidade` nos vasilhames com densidade informada.
- **Reconciliação de Matérias-Primas da Industrialização:** **346 de 368 (94,0%)** lotes de MP reconciliam exatamente com `saldo_inicial - consumos(OP) - retornos/perdas`.

---

## 5. ÍNDICE DOS RELATÓRIOS GERADOS EM `docs/auditoria/`

1. `RELATORIO_AUDITORIA_CHEMCTRL.md` — Este relatório consolidado e resumo executivo.
2. `MAPEAMENTO_MODULOS_E_TABELAS.md` — Mapa completo da arquitetura, módulos, telas, 43 tabelas, RPCs, triggers, views, RLS e operações multi-tabela.
3. `INCONSISTENCIAS_ENCONTRADAS.md` — Catálogo completo das 19 ocorrências com evidências, IDs reais, SQL de diagnóstico e referências de código.
4. `RECONCILIACAO_ESTOQUES.md` — Reconciliação independente completa (595 lotes `ARMAZENAGEM` + 368 `MATERIA_PRIMA` + tabela por produto + análise `HEAD` vs Working Tree).
5. `RASTREAMENTO_ORIGENS_E_LOTES.md` — Auditoria de composição de vasilhames, alteração manual de lote (Transbordo e Ind.), lotes compartilhados e reconstrução de casos reais de ponta a ponta.
6. `AUDITORIA_CARREGAMENTOS_E_BAIXAS.md` — Regras reais de baixa em carregamentos, tanques multi-lote, proporcionalidade, saídas duplicadas/canceladas e balanço de Tankas.
7. `AUDITORIA_ENTRADAS_PRODUCOES_TRANSBORDOS.md` — Auditoria integral de Entradas, OPs/Produções, Transbordos (ambos os módulos), Expedições, Bloqueios, Filtrações e Cálculos/Faturamento.
8. `AUDITORIA_INTERFACE_E_FUNCIONALIDADES.md` — Comparativo Interface vs. Banco por tela, divergências entre módulos, consultas quebradas (`404`) e auditoria de Usuários/Perfis/Permissões/Segurança.
9. `FUNCIONALIDADES_NAO_TESTADAS.md` — Limitações da auditoria somente leitura em produção e roteiro seguro de validação em ambiente isolado (staging).
10. `PLANO_DE_CORRECAO.md` — Plano detalhado e priorizado de correções (sem implementação), com arquivos, tabelas, migrations, saneamento histórico, validação e riscos.

---

> **Aviso de Conformidade:** Nenhuma alteração foi realizada no banco de produção ou nos arquivos de código do sistema. Aguardamos sua análise e autorização expressa antes de iniciar qualquer implementação.
