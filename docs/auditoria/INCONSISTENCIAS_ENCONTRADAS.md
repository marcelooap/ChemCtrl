# INCONSISTÊNCIAS ENCONTRADAS — CATÁLOGO FORENSE COM EVIDÊNCIAS

**Data:** 11/12/2026 | **Total:** 19 inconsistências (**9 Críticas**, **7 Altas**, **3 Médias**)

> Todas as ocorrências abaixo foram verificadas diretamente contra o banco de produção em modo **100% SOMENTE LEITURA** e cruzadas com o código-fonte em `main` (`HEAD` `2ca300a`).

---

## 1. INCONSISTÊNCIAS CRÍTICAS (9)

### `AUD-CRIT-01` — Exposição pública de `ind_lista_usuarios` (incluindo senha em texto puro) e leitura irrestrita de tabelas operacionais via chave `anon`
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Autenticação / Segurança Global (todas as telas)
- **Tabelas envolvidas:** `ind_lista_usuarios` + todas as tabelas `01_*` e `t_*` com políticas `allow_all_*` / `chemflow_anon_all_*`
- **ID do registro:** Todos os **24 registros** de `ind_lista_usuarios` (Administradores, Supervisores, Operacionais, Comercial, Clientes)
- **Valor na interface / esperado:** Acesso restrito a sessões autenticadas; senhas armazenadas exclusivamente como hash irreversível nunca exposto via API.
- **Valor encontrado no banco (via REST público com `anon` key sem `x-session-id`):** `GET /rest/v1/ind_lista_usuarios?select=*` retorna HTTP `200` com todas as 24 contas, expondo tanto `senha` (texto puro, 10–11 caracteres) quanto `senha_hash` (bcrypt 60 caracteres), e-mails, perfis e permissões. Da mesma forma, `01_estoque_produtos`, `01_vasilhames`, `01_transbordos`, `t_saidas`, `01_clientes`, etc. possuem políticas `USING (true) WITH CHECK (true)` para `anon` (`087_01_transbordos_e_01_expedicao.sql:1866`, `082_01_vasilhames_unificacao.sql:484`, `078_estoque_produtos_reestruturacao.sql:412`, `080_01_lista_producoes_reestruturacao.sql:275`).
- **Possível causa:** Arquitetura de autenticação customizada por `x-session-id` sem RLS restritivo em `ind_lista_usuarios` e tabelas operacionais, aliada à permanência da coluna legada `senha` em texto puro após adoção de `senha_hash`.
- **Arquivo / função envolvidos:** `src/lib/supabaseShared.js`, `src/modules/industrializacao/sql/078_estoque_produtos_reestruturacao.sql:409-415`, `082_01_vasilhames_unificacao.sql:481-489`, `087_01_transbordos_e_01_expedicao.sql:1864-1875`.
- **Impacto operacional:** Qualquer pessoa que inspecione o bundle JavaScript do frontend obtém a `anon` key e pode ler todas as senhas de administradores, consultar dados comerciais/fiscais de clientes e, pelas políticas `allow_all`, até modificar/excluir registros operacionais diretamente via PostgREST.
- **Solução recomendada:** Remover imediatamente a coluna `senha` em texto puro após garantir `senha_hash` em 100% dos usuários; bloquear `SELECT/INSERT/UPDATE/DELETE` direto para `anon` em `ind_lista_usuarios` (expondo somente via RPC `SECURITY DEFINER` com sessão validada); implementar RLS baseado em validação de sessão (`has_valid_session()` / JWT assinado) nas tabelas `01_*` e `t_*`.
- **SQL de diagnóstico (somente leitura):**
```sql
SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE tablename IN ('ind_lista_usuarios', '01_estoque_produtos', '01_vasilhames', '01_transbordos', 't_saidas')
ORDER BY tablename, policyname;

SELECT count(*) AS total_usuarios,
       count(senha) FILTER (WHERE coalesce(trim(senha), '') <> '') AS com_senha_texto_puro,
       count(senha_hash) FILTER (WHERE coalesce(trim(senha_hash), '') <> '') AS com_senha_hash
FROM public.ind_lista_usuarios;
```

---

### `AUD-CRIT-02` — Divergência massiva entre `01_estoque_produtos.saldo_final` (banco) e saldo físico/recalculado em 47 de 595 lotes `ARMAZENAGEM` (17 produtos)
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Transbordo (`Estoque`, `Saida`) / Painel (`Dashboard`, relatórios que leem `saldo_final`)
- **Tabela envolvida:** `01_estoque_produtos` (`origem = 'ARMAZENAGEM'`)
- **IDs de registros representativos:**
  - `METANOL`: `E677` (`id=817`, DB `29.670` vs Calc `1.765,22`), `E786` (`id=980`, DB `38.640` vs Calc `21.612,62`), `E514` (`id=552`, DB `12.303,71` vs Calc `0`), `E718` (`id=877`, DB `20.912` vs Calc `13.630,61`), `E632` (`id=705`, DB `7.005,48` vs Calc `0`), `E508` (`id=546`, DB `6.335,56` vs Calc `1.187,86`) → **+76.671 kg de estoque fantasma no banco**.
  - `SCAVENREP O2BS`: `E586` (`id=648`, DB `31.412` vs Calc `5.212`), `E763` (`id=943`, DB `10.000` vs Calc `0`) → **+40.076 L fantasma no banco**.
  - `REPCLEAN`: **`E813` (`id=1024`, 15.000 L) e `E814` (`id=1025`, 15.000 L)** de 10/12/2026 foram transferidos via `T637`/`T636` para **TANKA 34 e TANKA 32** (estão fisicamente em tanka, NÃO expedidos!), mas constam com **`saldo_final = 0` no banco** (**-30.000 L sumidos do banco**), enquanto `E711` (`id=865`, DB `25.000` vs Calc `0`) e `E758` (`id=938`, DB `10.000` vs Calc `0`) carregam +35.000 L fantasma.
  - `PROSOLV SI 9081`: `E748` (`id=925`, DB `21.600` vs Calc `9.676,94`), `E633` (`id=706`, DB `5.520` vs Calc `522,88`), `E282` (`id=54`, DB `4.119,13` vs Calc `1.459,13`) → DB `74.784,13 kg` vs Físico `58.076 kg` vs Motor `49.453,95 kg`.
  - `PROSOLV EB 7156`: `E683` (`id=824`, DB `15.340` vs Calc/Físico `20.490`) → **-5.150 kg faltando no banco**.
  - `ALCOOL ANIDRO`: `E604` (`id=666`, DB `10.000` vs Físico/Calc `0`) → **+10.000 L fantasma no banco** (expedido no pátio sem `t_saidas` fiscal).
  - `SISBRAX SCAVE O-39`: `E557` (`id=600`), `E428` (`id=449`) → **+11.700 kg fantasma no banco**.
- **Valor na interface vs Banco vs Esperado:** Exemplo `METANOL`: Interface (`Transbordo → Estoque`) = `38.196,49 kg` \| Banco (`01_estoque_produtos.saldo_final`) = `114.867,94 kg` \| Físico independente (`Pátio + Tankas`) = `35.820,3 kg` (`Entradas - Saídas = 39.863,8 kg`).
- **Possível causa:**
  1. Quando vasilhames abastecidos por **Tankas** são expedidos, `01_vasilhames.composicao[].estoque_id` contém o UUID da Tanka ou `NULL`, fazendo `resolveEstoqueIdsFromSaidaConvencional` falhar em identificar todas as origens para passar a `syncEstoqueSaldos()`.
  2. Saídas diretas do pátio sem registro fiscal (`ALCOOL ANIDRO`) não disparam `syncEstoqueSaldos()`.
  3. Transbordos ou ações recentes em `E813`/`E814` zeraram `saldo_final` indevidamente no banco.
  4. Ausência de movimentação/ledger transacional no banco — o saldo persistido depende de chamadas best-effort do cliente React.
- **Arquivo / função envolvidos:** `src/modules/transbordo/lib/estoqueSaldo.js:2708-2735` (`resolveEstoqueIdsFromSaidaConvencional`), `estoqueSaldo.js:4209-4280` (`syncEstoqueSaldos`), `src/modules/transbordo/lib/saidaFiscal.js:799,1204`.
- **Impacto operacional:** Relatórios, dashboards, reservas, faturamento e integrações que leem `01_estoque_produtos.saldo_final` enxergam dezenas de toneladas inexistentes (ou deixam de enxergar 30.000 L reais de `REPCLEAN`).
- **Solução recomendada:** Centralizar o cálculo e persistência de saldo em função/ledger no banco (ou rotina transacional completa que resolva toda a cadeia Tanka + ajustes + expedições diretas) e executar reconciliação controlada após validação operacional de cada lote listado em `RECONCILIACAO_ESTOQUES.md`.
- **SQL de diagnóstico (somente leitura):**
```sql
SELECT id, codigo, produto_nome, lote, unidade_medida,
       saldo_inicial, saldo_final, saldo_embalado, saldo_tanque, saldo_tanka, saldo_baixado
FROM public."01_estoque_produtos"
WHERE origem = 'ARMAZENAGEM'
  AND id IN (817, 980, 552, 877, 705, 546, 648, 943, 1024, 1025, 865, 938, 925, 824, 666)
ORDER BY produto_nome, id;
```

---

### `AUD-CRIT-03` — `syncEstoqueSaldos()`, `Painel/operacional/Estoque.jsx` e `SaidaForm.jsx` ignoram `01_estoque_ajuste`
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Transbordo (`SaidaForm.jsx`) / Painel (`operacional/Estoque.jsx`) / Motor (`estoqueSaldo.js`)
- **Tabelas envolvidas:** `01_estoque_ajuste`, `01_estoque_produtos`
- **IDs de registros afetados (9 lotes com `diff_sem_ajuste === 0.00`):**
  - `METILDIETANOLAMINA - IBC 1000 L`: `E374/id=395` (`-9.000`), `E373/id=394` (`-4.000`), `E406/id=427` (`-1.000`), `E375/id=396` (`-999`) → **-14.999 kg**.
  - `BACTIRAM 3000`: `E228/id=3` (`-4.950`), `E228/id=1` (`+1` e `+1` duplicados em 3 min em 07/12/2026 porque o primeiro ajuste não refletiu no banco!) → **-4.948 kg**.
  - `BACTIREP THPS 75`: `E486/id=521` (`-286`), `E237/id=18` (`-143`) → **-429 L**.
  - `DICLOROISOCIANURATO DE SODIO 60% BD 14 kg`: `E621/id=694` (`-42`) → **-42 kg**.
- **Valor na interface vs Banco:** Para `METILDIETANOLAMINA - IBC 1000 L`:
  - `Transbordo → Estoque` e `Painel → Comercial → Reservar Material`: **`14.999 kg`**
  - `Painel → Operacional → Estoque` e `Transbordo → SaidaForm`: **`29.998 kg`**
  - `01_estoque_produtos.saldo_final` (Banco): **`29.998 kg`**
- **Possível causa:** `syncEstoqueSaldos` (`src/modules/transbordo/lib/estoqueSaldo.js:4250`) usa `options.ajustesManuais || []` sem buscar `01_estoque_ajuste` e nenhum dos seus 8 chamadores passa `ajustesManuais`. Em `src/modules/painel/pages/operacional/Estoque.jsx:179` e `src/modules/transbordo/pages/SaidaForm.jsx:332`, o 4º argumento passado a `createEstoqueSaldoContext` é literalmente `[]`.
- **Impacto operacional:** **O mesmo produto exibe saldos diferentes em telas distintas do sistema**, ajustes manuais são silenciosamente revertidos no banco e `SaidaForm` permite criar saídas de material já baixado por ajuste.
- **Solução recomendada:** Carregar `01_estoque_ajuste` obrigatoriamente dentro de `syncEstoqueSaldos`, `Painel/operacional/Estoque.jsx` e `SaidaForm.jsx` (e idealmente persistir o efeito do ajuste via trigger/RPC transacional em `01_estoque_produtos`).
- **SQL de diagnóstico (somente leitura):**
```sql
SELECT a.id AS ajuste_id, a.created_at, a.estoque_id, e.codigo, e.produto_nome, e.lote,
       a.quantidade_anterior, a.quantidade_nova, (a.quantidade_nova - a.quantidade_anterior) AS delta,
       e.saldo_final AS saldo_atual_banco
FROM public."01_estoque_ajuste" a
LEFT JOIN public."01_estoque_produtos" e ON e.id = a.estoque_id
ORDER BY a.created_at DESC;
```

---

### `AUD-CRIT-04` — Quebra de rastreabilidade de origem em `01_vasilhames.composicao` (736 de 1.592 fatias sem `01_estoque_produtos` válido)
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Transbordo (`Vasilhames`, `Transbordo`, `Saida`)
- **Tabelas envolvidas:** `01_vasilhames`, `01_estoque_produtos`, `01_cadastro_tanka`
- **Distribuição integral das 1.592 fatias (`origem_modulo = 'TRANSBORDO'`):**
  - **856 fatias (53,8%):** apontam para `legacy_estoque_id` / `legacy_entrada_id` válido em `01_estoque_produtos`.
  - **354 fatias (22,2%):** armazenam o **UUID de uma Tanka (`01_cadastro_tanka.id`)** no campo `estoque_id`! Ex.: `id_registro: 1173` (placa `29553-3`, `SCAVENREP O2BS`, **`No Pátio`**, 3 lotes `OF-1379-26`, `OF-1415-26`, `OF-1489-26` manual) — todas as 3 fatias compartilham `estoque_id = d709b3f8-...` (TANKA 33); `id_registro: 599` (`25453-8`, `PROSOLV SI 9207 DW`, 3 lotes) — todas com `estoque_id = 81793e40-...` (TANKA 08).
  - **366 fatias (23,0%):** possuem `estoque_id = NULL` e `entrada_id = NULL`! Ex.: `id_registro: 1277` (`14012-5`, `PROSOLV SI 9207 DW`, **`No Pátio`**, 3 lotes `3749572`, `3756755`, `3760892`) com todos nulos; `b50f0bdf-...` (`30072-3`, `SCAVENREP O2BS`, 2 lotes renomeados manualmente para `OS-2022-26`) ambos nulos.
  - **16 fatias (1,0%):** contêm `estoque_id` órfão ausente tanto em `01_estoque_produtos` quanto em `01_cadastro_tanka` (ex.: `id_registro` `1458`, `1938`, `1044`, `1254`, `1255`, `1276`, `1382`, `889`, `890`, `891`).
- **Possível causa:** Ao criar um transbordo cuja origem é uma Tanka, a composição do vasilhame destino grava o ID da Tanka no campo `estoque_id` em vez de desdobrar as origens reais de `01_estoque_produtos` presentes na Tanka; edições manuais de lote (`applyEditedLotesToComposicao:2266-2275`) e fluxos antigos inserem fatias sem `estoque_id`.
- **Impacto operacional:** Impossibilidade de saber, olhando o registro do vasilhame, de qual registro de `01_estoque_produtos` veio cada litro armazenado ou expedido; falha no disparo de `syncEstoqueSaldos()` após saída fiscal.
- **Solução recomendada:** Separar semanticamente `origem_estoque_id` (FK estável para `01_estoque_produtos.id`) de `origem_tanka_id` (`01_cadastro_tanka.id`) e exigir propagação das origens reais de estoque em todo transbordo Tanka → Vasilhame e em toda edição de lote.

---

### `AUD-CRIT-05` — Alteração manual de número de lote sobrescreve a identificação original sem histórico e conflita com lotes compartilhados
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Transbordo (`Vasilhames.jsx`) e Industrialização (`Vasilhames.jsx`)
- **Tabelas envolvidas:** `01_vasilhames`, `01_estoque_produtos`
- **Evidências reais no banco:**
  - **341 vasilhames** do Transbordo marcados com `lote_manual = true` (337 já expedidos em `t_saidas`).
  - **185 fatias** com `composicao[].lote != 01_estoque_produtos.lote` da origem vinculada.
  - **46 origens de estoque** circulam sob 2 a 5 lotes apresentados diferentes (ex.: `E237/id=18` `BACTIREP THPS 75`, lote original `OF-1424-26`, renomeado em vasilhames para `OS-1826-26`, `OS-1911-26`, `OS-1880-26`, `OS-1912-26`, `OS-1972-26`).
  - **115 números de lote compartilhados** entre registros distintos em `01_estoque_produtos` (90 do mesmo produto em entradas diferentes, ex.: `PA26-00936.001`, `OF-1424-26`, `OS-1627-26`; e 25 compartilhados por **produtos diferentes**, ex.: `01/2627`, `09/26-27`, `OF-1420-26`).
  - **59 vasilhames** da Industrialização apresentam `01_vasilhames.lote != composicao[0].lote` (ex.: `BRYC013072` no cabeçalho vs `260717-075` na composição da `OP75`).
- **Arquivo / função envolvidos:** `src/modules/transbordo/lib/vasilhameComposicao.js:2249-2316` (`applyEditedLotesToComposicao` recebe `lote_original` mas descarta-o e sobrescreve `c.lote`); `src/modules/industrializacao/pages/Vasilhames.jsx:935` (edita apenas `editing.lot` no cabeçalho sem sincronizar `composicao`).
- **Impacto operacional:** Perda da identificação original do lote na etiqueta/histórico; risco de baixa atingir origem errada quando `estoque_id` é nulo/tanka e o motor recorre a casamento pela string `lote`.
- **Solução recomendada:** Persistir explicitamente em cada fatia `origem_estoque_id`, `lote_original` (imutável) e `lote_operacional` (editável), além de tabela/array de auditoria (`lote_historico`: quem alterou, quando, de/para, motivo). Na Industrialização, sincronizar cabeçalho e composição mantendo `lote_original`.

---

### `AUD-CRIT-06` — Composição duplicada (2× o volume do tanque) em 10 vasilhames do Transbordo
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Transbordo (`Vasilhames`, `Entrada`, `Transbordo`)
- **Tabela envolvida:** `01_vasilhames`
- **IDs dos 10 registros afetados:**
  - `REPCLEAN`: `id_registro` **`889`, `890`, `891`, `892`** — `volume = 5.000 L`, `sum(composicao) = 10.000 L` (**+5.000 L**, fator 2×, contendo fatia de `T121` duplicada sobre entrada posterior).
  - `METANOL`: `id_registro` **`1493`, `1494`** (`volume = 5.000 L`, `sum(composicao) = 10.000 L`) e **`1495`** (`volume = 1.500 L`, `sum(composicao) = 3.000 L`) — decorrentes da saída cancelada `S307` + reentrada `E691` que manteve fatias de `T424`.
  - Outros 3 registros: `id_registro` **`1621`**, **`1900`**, **`788`**.
- **Possível causa:** Reutilização de placa de vasilhame expedido (ou reentrada após cancelamento) concatenando a composição anterior em vez de iniciar nova composição limpa para o novo ciclo do tanque.
- **Impacto operacional:** Pesos proporcionais (`weightForEstoqueInVasilhame`) ficam distorcidos em 50%/50% entre um lote antigo já expedido e o lote real atual, baixando metade da quantidade do estoque errado!

---

### `AUD-CRIT-07` — Vasilhame ativo `No Pátio` da Industrialização com divergência de `-4.645 L` e Tankas duplicadas `No Pátio` com produtos diferentes
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Industrialização (`Vasilhames`, `Tankagem`)
- **Tabela envolvida:** `01_vasilhames` (`origem_modulo = 'INDUSTRIALIZACAO'`)
- **IDs dos registros:**
  1. **`5e3fa366-...` (`id_registro: 1705`, placa `14928-8`, produto `RO SC F656`, `status = 'No Pátio'`)**: `volume = 355 L`, porém `composicao[0].volume_atual = 5.000 L` (`OP354`) — **diferença de `-4.645 L` em vasilhame ativo no pátio**.
  2. **`TANKA 38` (duplicidade ativa com produtos incompatíveis)**: `id_registro: 1667` (`ÁCIDO ACÉTICO GLACIAL`, `volume = 19.422 L`, `No Pátio`) **E** `id_registro: 1829` (`SISBRAX ACE 75`, `OP361`, `volume = 9.703 L`, `No Pátio`) ativos simultaneamente!
  3. **`TANKA 41` (duplicidade ativa)**: `id_registro: 1720` (`ÁCIDO ACÉTICO GLACIAL`, `volume = 0`, mantido `No Pátio`) **E** `id_registro: 1874` (`SISBRAX ACE 75`, `OP365`, `volume = 25.000 L`, `No Pátio`).
- **Possível causa:** Edição manual de volume no cabeçalho do vasilhame (`Industrializacao/Vasilhames.jsx:938`) sem atualizar `composicao`; ausência de constraint `UNIQUE` parcial para `placa` com `status = 'No Pátio'`.
- **Impacto operacional:** Estoque físico errado em tela no pátio da Industrialização e risco de operação/expedição sobre o registro errado da Tanka 38/41.

---

### `AUD-CRIT-08` — 4 vasilhames constam expedidos em DUAS saídas `enviado_fiscal` distintas em `t_saidas`
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Transbordo (`Saídas`) / Painel (`Faturamento`, `Logística`)
- **Tabela envolvida:** `t_saidas` (JSONB `itens`), `01_vasilhames`
- **IDs reais encontrados:**
  1. Vasilhame `a592d47e-...` (`OEGU921162`, `REPCLEAN`, `5.350 kg`, criado em `2026-11-13` via `T390`): aparece em **`S027`** (`2026-10-14` — **um mês antes de o vasilhame existir!**) **E** em **`S288`** (`2026-11-19`).
  2. Vasilhame `27d37db9-...` (`OS-2045-26`, `REPCLEAN`, `5.350 kg`): aparece em **`S027`** **E** em **`30997d81-...`**.
  3. Vasilhame `d9b021ff-...` (`OS-1986-26`, `REPCLEAN`, `5.350 kg`): aparece em **`S027`** **E** em **`c5a84a54-...`**.
  4. Vasilhame `fa0ffae4-...` (`13062-3`, `IDOS 143 AGA`, `OS-2023-26`, `1.605 kg`): aparece em **`S354`** **E** em **`24a4319f-...`** (`S020` legado).
- **Possível causa:** Remapeamento histórico de `vasilhame_id` por placa (sem discriminar ciclo/data) durante migração ou reuso de placa na saída antiga `S027`/`S020`, sem bloqueio de unicidade de expedição por `vasilhame_id` no banco.
- **Impacto operacional:** Distorção em relatórios de volume expedido e faturamento (+15.000 L duplicados em `REPCLEAN`); exigiu o remendo `remainingByVas` em `estoqueSaldo.js:1879` para não baixar estoque 2× em runtime.

---

### `AUD-CRIT-09` — Distribuição por local (`saldo_embalado / saldo_tanque / saldo_tanka`) obsoleta em 102 lotes no banco e 2 lotes positivos ilocalizáveis
- **Gravidade:** `CRÍTICA`
- **Módulo / Tela:** Transbordo (`Estoque`) / Banco (`01_estoque_produtos`)
- **Tabela envolvida:** `01_estoque_produtos`
- **Evidências:**
  - **102 lotes `ARMAZENAGEM`** apresentam divergência entre o split salvo no banco e a localização real calculada (ex.: `E315`, `E316`, `E309`, `E257`, `E284`, `E288` já transferidos para vasilhames no pátio ainda constam no banco como `100% saldo_tanka` e `0 saldo_tanque`).
  - **2 lotes com saldo positivo sem localização física atribuível (`emb=0, tq=0, tk=0`)**: **`E271` (`id=44`, `PROSOLV HS 8785`, `saldo_final = 11.500,3 kg`)** e **`E324` (`id=334`, `PROSOLV SI 9039`, `saldo_final = 3.428 kg`)**.
- **Arquivo / função envolvidos:** `src/modules/transbordo/lib/estoqueSaldo.js:4269` (`syncEstoqueSaldos` envia apenas `{ id, saldo_final }` e nunca atualiza as colunas de localização); `src/modules/transbordo/services/estoqueProdutos.js` (joga todo `saldo_final` na modalidade original de entrada).
- **Impacto operacional:** Impossibilidade de confiar nas colunas de localização do banco para relatórios gerenciais ou bloqueios por local; 14,9 toneladas em `E271`/`E324` constam como saldo mas o motor não consegue dizer onde estão fisicamente.

---

## 2. INCONSISTÊNCIAS ALTAS (7)

### `AUD-HIGH-01` — Saída cancelada `S307` (`METANOL`) mantém `enviado_ao_fiscal = true` e vasilhames como `Expedido`
- **Gravidade:** `ALTA` | **Módulo:** Transbordo (`Saídas`) | **Tabelas:** `t_saidas`, `01_vasilhames`
- **Registro:** `t_saidas.id = 7a7c1b6b-...` (`codigo_saida = 'S307'`, `status = 'cancelado'`, `enviado_ao_fiscal = true`, data `2026-11-24`); vasilhames `id_registro = 1373, 1374, 1378`.
- **Impacto:** Cancelamento não reverteu `enviado_ao_fiscal` nem devolveu os vasilhames ao pátio, gerando a reentrada `E691` no dia seguinte (`2026-11-25`) e duplicando as fatias `T424` (`AUD-CRIT-06`).

### `AUD-HIGH-02` — 4 itens de saídas `enviado_fiscal` apontam para `vasilhame_id` órfão/inexistente
- **Gravidade:** `ALTA` | **Módulo:** Transbordo (`Saídas`) | **Tabelas:** `t_saidas`, `01_vasilhames`
- **Registros:** `vasilhame_id = 183a9b16-...` (3 itens, lote `3734679`, `1.515 kg` cada) e `vasilhame_id = da6c3c06-...` (1 item, lote `2026-PARA-000221`, `3.960 kg`).
- **Impacto:** Como `calcSaidasConvencional` executa `if (!v) continue;` (`estoqueSaldo.js:1888`), esses **8.505 kg** expedidos **nunca são abatidos** do saldo do lote de origem quando o vasilhame é deletado!

### `AUD-HIGH-03` — 2 Tankas excedem a capacidade física no balanço `IN − OUT` de `01_transbordos`
- **Gravidade:** `ALTA` | **Módulo:** Transbordo / Industrialização (`Tankagem`) | **Tabelas:** `01_cadastro_tanka`, `01_transbordos`, `01_expedicao`
- **Registros:**
  - **`TANKA 34`** (`ITKU 260058-4`, `REPCLEAN`, capacidade `25.000 L`): `IN = 295.111,55 L`, `OUT = 267.549,77 L` → **`net = 27.561,79 L`** (**+2.561,79 L acima da capacidade física**).
  - **`TANKA 36`** (`ITKU 260062-4`, `SISBRAX ACE 75`, capacidade `26.000 L`): `IN = 38.844 L`, `OUT = 0 L` → **`net = 38.844 L`** (**+12.844 L acima da capacidade física**), pois saídas da Industrialização (`01_expedicao`) não geram débito no ledger `01_transbordos` da Tanka.
- **Impacto:** Saldo calculado de tankagem irrealista e propagação de erro no algoritmo FIFO de distribuição para vasilhames.

### `AUD-HIGH-04` — `quitacaoOt.js` consulta tabela removida `cadastro_produtos` (HTTP 404 silenciado)
- **Gravidade:** `ALTA` | **Módulo:** Painel (`Operacional → Quitação de OT`) | **Arquivo:** `src/modules/painel/lib/quitacaoOt.js:624,816`
- **Descrição:** As duas consultas usam `.from('cadastro_produtos')` em vez de `.from('01_cadastro_produtos')`. O erro `404` do PostgREST é engolido pelo bloco `catch { /* ignore */ }` (linha 634), fazendo `filtradoById` e `filtradoByCodigo` ficarem vazios e classificando **todos os produtos como `produto_filtrado = false`**.
- **Impacto:** Classificação incorreta de operações de filtração na Quitação de OT e possível impacto na apuração/faturamento de serviços de filtração.

### `AUD-HIGH-05` — 102 lotes ativos de `MATERIA_PRIMA` (`saldo_final > 0`), 44 vasilhames ativos da Industrialização e 16 `01_transbordos` com `produto_id = NULL`
- **Gravidade:** `ALTA` | **Módulo:** Industrialização (`Estoque MP`, `Vasilhames`, `Transbordo`) | **Tabelas:** `01_estoque_produtos`, `01_vasilhames`, `01_transbordos`
- **Detalhes:**
  - Em `01_estoque_produtos`: os **267 registros** com `produto_id IS NULL` e `saldo_final <= 0` estão **conformes à regra operacional** e **NÃO** são classificados como erro. Entretanto, existem **102 registros de `MATERIA_PRIMA` com `saldo_final > 0` e `produto_id IS NULL`**, dos quais **100** possuem correspondência direta em `01_cadastro_produtos` (98 pelo código, 2 pelo nome).
  - Em `01_vasilhames`: **100% dos 44 vasilhames ativos `No Pátio`** da Industrialização possuem `produto_id = NULL`.
  - Em `01_transbordos`: **16 registros** possuem `produto_id = NULL`.
- **Possível causa:** `rowFromMp()` em `estoqueProdutos.js` e o serviço de criação de vasilhames da Industrialização não populam `produto_id`.

### `AUD-HIGH-06` — 22 de 368 lotes de `MATERIA_PRIMA` divergem do balanço de consumo e 2 lotes contêm caracteres de controle/espaços
- **Gravidade:** `ALTA` | **Módulo:** Industrialização (`Estoque MP`, `Produções`) | **Tabelas:** `01_estoque_produtos`, `01_lista_producoes`, `ind_retornos_perdas`
- **Detalhes:** Embora 346/368 (94,0%) reconciliem exatamente, 22 lotes divergem: destaque para **`ÁGUA` (`id=141`, lote `00000`)**, com `saldo_inicial = 100.000`, consumos em OPs = `682.098,74` e `saldo_final = 7.283,54` (recarregada sem nova entrada formal); além de 21 MPs históricas (`E48`, `E50`, `E4`, `E38`, `E107`, `E457`, etc.) zeradas ou ajustadas sem evento de movimentação. Dois lotes possuem whitespace invisível no número do lote: `"\tH171Q94003"` (`id=264`) e `"H171QBA009 "` (`id=675`), quebrando buscas e junções exatas.

### `AUD-HIGH-07` — Dessincronização entre `01_estoque_produtos.bloqueado` e `t_estoque_bloqueios` + registros de teste em produção
- **Gravidade:** `ALTA` | **Módulo:** Transbordo / Industrialização (`Bloqueios de Lotes`) | **Tabelas:** `01_estoque_produtos`, `t_estoque_bloqueios`
- **Registros:**
  - 3 lotes marcados com `01_estoque_produtos.bloqueado = true` (`MP 122 / id=320`, `SODIUM HYPOCHLORITE CMD / id=798` e `id=644`) possuem apenas eventos inativos (`ativo = false`, `quantidade_bloqueada = null`) em `t_estoque_bloqueios`.
  - 1 bloqueio ativo (`E266 / id=39`, `PROSOLV HS 8785`) totaliza `39.479,5 kg` bloqueados contra `saldo_final = 39.480 kg` (resíduo de `0,5 kg` aparentemente disponível).
  - 2 eventos com `motivo = 'teste'` criados para `E814` existem na tabela de produção.

---

## 3. INCONSISTÊNCIAS MÉDIAS (3)

### `AUD-MED-01` — Tarifa de vasilhames (`t_faturamento_tarifas_vasilhames`) com vigência expirada de 1 único dia
- **Gravidade:** `MÉDIA` | **Módulo:** Painel (`Faturamento de Vasilhames`) | **Tabela:** `t_faturamento_tarifas_vasilhames`
- **Evidência:** A única linha cadastrada possui `vigencia_inicio = '2026-02-01'` e `vigencia_fim = '2026-02-01'`. Qualquer cálculo de diária posterior a `01/02/2026` fica sem tarifa ativa vigente.

### `AUD-MED-02` — Grafia inconsistente em `01_vasilhames.tipo` (hífen ASCII vs en-dash Unicode)
- **Gravidade:** `MÉDIA` | **Módulo:** Transbordo / Industrialização (`Vasilhames`) | **Tabela:** `01_vasilhames`
- **Evidência:** `'IBC - 1.000 L'` (9 registros, ASCII `U+002D`) vs `'IBC – 1.000 L'` (14 registros, en-dash `U+2013`), fragmentando filtros por tipo de embalagem e totalizadores.

### `AUD-MED-03` — Tabelas legadas residuais, 167 vasilhames Ind. sem `composicao` e alteração local não commitada divergindo da `HEAD` em 6 lotes
- **Gravidade:** `MÉDIA` | **Módulo:** Banco / Transbordo / Industrialização
- **Evidências:**
  1. `t_transbordos` (562 linhas) e `ind_transbordo_ind` (107 linhas) permanecem em produção (`088_drop_legacy_transbordo_tables.sql` não aplicado).
  2. **167 de 670** vasilhames da Industrialização (históricos/expedidos) não possuem `composicao` populada.
  3. Alterações locais ainda não commitadas no Working Tree (`src/modules/transbordo/lib/estoqueSaldo.js`) alteram o saldo calculado de **6 lotes** em relação à `HEAD` (`2ca300a`): `E232` (`112,15→0`), `E236` (`8.875,95→5.000`), `E305` (`3.317,64→0`), `E344` (`2.438,21→0`), **`E809` (`18.250→15.375` — atenção: reduz ainda mais o saldo já subestimado de `PROSOLV SI 9081`!)** e `E810` (`30.000→27.531,1`). Recomenda-se revisão forense antes de commitar.
