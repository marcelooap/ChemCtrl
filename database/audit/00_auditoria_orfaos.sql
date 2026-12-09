-- ============================================================================
-- ChemCtrl — AUDITORIA DE INTEGRIDADE, ÓRFÃOS E DUPLICIDADES (SOMENTE LEITURA)
-- ============================================================================
-- Finalidade:
--   Diagnosticar órfãos de referência, duplicidades que impediriam futuras
--   constraints UNIQUE/FK e inconsistências de saldo no banco ATUAL, refletindo
--   as migrations aplicadas até 077 (incluindo 047 receitas em linhas, 049/050
--   cadastro_tanka, 055 cadastro_pedidos_ind, 065 remoção de t_entradas /
--   t_estoque / estoque_mp, 067 ajustes manuais, 071 unificação de saldos em
--   estoque_produtos, 076 bloqueio de lotes e 077 ind_misturadores).
--
-- Regras:
--   - Contém EXCLUSIVAMENTE comandos SELECT.
--   - NÃO altera estrutura, dados, permissões ou sequences.
--   - Selecione e execute CADA BLOCO [2.xx] individualmente no SQL Editor do
--     Supabase (Ctrl+Enter sobre o bloco selecionado).
--   - Classificação esperada por consulta:
--       0 linhas = OK
--       >0 linhas = analisar (órfão, duplicidade ou inconsistência a tratar)
-- ============================================================================


-- ============================================================================
-- BLOCO 1 — CLIENTES E PRODUTOS
-- ============================================================================

-- [2.01] Duplicidade de nomes em t_clientes (bloqueante para "01_clientes" único)
SELECT
  lower(btrim(nome)) AS cliente_norm,
  COUNT(*)::bigint AS qtd,
  array_agg(id ORDER BY created_at NULLS LAST, id) AS ids,
  array_agg(nome ORDER BY created_at NULLS LAST, id) AS nomes
FROM t_clientes
GROUP BY lower(btrim(nome))
HAVING COUNT(*) > 1
ORDER BY qtd DESC, cliente_norm;

-- [2.02] Duplicidade de produtos em cadastro_produtos (par codigo+produto e codigo isolado)
SELECT
  'duplicidade_codigo_produto' AS check_name,
  lower(btrim(codigo)) AS codigo_norm,
  lower(btrim(produto)) AS produto_norm,
  COUNT(*)::bigint AS qtd,
  array_agg(id ORDER BY created_at NULLS LAST, id) AS ids
FROM cadastro_produtos
GROUP BY lower(btrim(codigo)), lower(btrim(produto))
HAVING COUNT(*) > 1
ORDER BY qtd DESC, codigo_norm;

-- [2.03] Duplicidade de codigo em cadastro_produtos (mesmo código com nomes diferentes)
SELECT
  'codigo_multiplos_nomes' AS check_name,
  lower(btrim(codigo)) AS codigo_norm,
  COUNT(*)::bigint AS qtd,
  array_agg(DISTINCT produto) AS nomes_distintos,
  array_agg(id ORDER BY created_at NULLS LAST, id) AS ids
FROM cadastro_produtos
WHERE codigo IS NOT NULL AND btrim(codigo) <> ''
GROUP BY lower(btrim(codigo))
HAVING COUNT(*) > 1
ORDER BY qtd DESC, codigo_norm;

-- [2.04] Órfãos e divergências em cadastro_produtos.cliente_id → t_clientes(id)
SELECT
  CASE
    WHEN p.cliente_id IS NOT NULL AND c.id IS NULL THEN 'cliente_id_orfao'
    WHEN p.cliente_id IS NULL AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> '' THEN 'sem_cliente_id_com_nome'
    WHEN p.cliente_id IS NOT NULL AND c.id IS NOT NULL
         AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> ''
         AND lower(btrim(p.cliente_nome)) <> lower(btrim(c.nome)) THEN 'cliente_nome_divergente'
  END AS tipo_inconsistencia,
  p.id AS produto_id,
  p.codigo,
  p.produto,
  p.cliente_id,
  p.cliente_nome,
  c.nome AS cliente_cadastro
FROM cadastro_produtos p
LEFT JOIN t_clientes c ON c.id = p.cliente_id
WHERE (p.cliente_id IS NOT NULL AND c.id IS NULL)
   OR (p.cliente_id IS NULL AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> '')
   OR (p.cliente_id IS NOT NULL AND c.id IS NOT NULL
       AND p.cliente_nome IS NOT NULL AND btrim(p.cliente_nome) <> ''
       AND lower(btrim(p.cliente_nome)) <> lower(btrim(c.nome)))
ORDER BY tipo_inconsistencia, p.codigo;


-- ============================================================================
-- BLOCO 2 — ESTOQUE (estoque_produtos), BLOQUEIOS E AJUSTES MANUAIS
-- ============================================================================

-- [2.05] Órfãos em estoque_produtos (produto_id, cliente_id, vasilhame_id)
SELECT 'estoque_produtos.produto_id' AS check_name, ep.id::text AS registro_id, ep.produto_id::text AS orphan_fk, ep.produto_nome AS detalhe
FROM estoque_produtos ep
LEFT JOIN cadastro_produtos p ON p.id = ep.produto_id
WHERE ep.produto_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT 'estoque_produtos.cliente_id', ep.id::text, ep.cliente_id::text, ep.cliente_nome
FROM estoque_produtos ep
LEFT JOIN t_clientes c ON c.id = ep.cliente_id
WHERE ep.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 'estoque_produtos.vasilhame_id', ep.id::text, ep.vasilhame_id::text, ep.lote
FROM estoque_produtos ep
LEFT JOIN t_vasilhames v ON v.id = ep.vasilhame_id
WHERE ep.vasilhame_id IS NOT NULL AND v.id IS NULL
ORDER BY check_name, registro_id;

-- [2.06] Inconsistências reais de saldo e identificação em estoque_produtos (pós-067/068/071)
-- Notas técnicas (conforme migrations 067, 068 e 071):
--   1. expedido é coluna GENERATED ALWAYS AS (GREATEST(0, saldo_inicial - saldo_final)) STORED,
--      não sendo invariável igual a (saldo_inicial - saldo_final).
--   2. Em t_ajustar_saldo_estoque (068):
--      - ajustes em tipo_local IN ('tanque', 'tanka') deslocam TANTO saldo_inicial QUANTO
--        saldo_final por quantidade_signed (não alteram saldo_final - saldo_inicial);
--      - ajustes em tipo_local = 'embalado' alteram SOMENTE saldo_final (mantendo saldo_inicial).
--   3. Limitação documentada: sem um ledger único para todas as demais movimentações de
--      estoque, a verificação de (saldo_final > saldo_inicial) adota critério conservador
--      comparando o excesso com os ajustes manuais de tipo_local = 'embalado':
--      - excesso > soma de aumentos embalado (+0.001) => não justificado pelos ajustes;
--      - excesso > soma líquida embalado (+0.001)     => revisar ajustes líquidos do lote.
WITH ajustes_embalado AS (
  SELECT
    ep.id AS estoque_produtos_id,
    COALESCE(SUM(a.quantidade) FILTER (WHERE a.tipo_ajuste = 'aumentar'), 0)::numeric AS ajustes_embalado_aumentos,
    COALESCE(SUM(a.quantidade_signed), 0)::numeric AS ajustes_embalado_liquido
  FROM estoque_produtos ep
  LEFT JOIN t_estoque_ajustes_manuais a
    ON a.tipo_local = 'embalado'
    AND (
      a.estoque_produtos_id = ep.id
      OR (ep.legacy_estoque_id IS NOT NULL AND a.estoque_id = ep.legacy_estoque_id)
    )
  GROUP BY ep.id
)
SELECT
  ep.id,
  ep.id_entrada,
  ep.origem,
  ep.produto_codigo,
  ep.produto_nome,
  ep.lote,
  ep.saldo_inicial,
  ep.saldo_final,
  ep.expedido,
  round(GREATEST(0, ep.saldo_final - ep.saldo_inicial)::numeric, 3) AS excesso_sobre_inicial,
  ae.ajustes_embalado_aumentos,
  ae.ajustes_embalado_liquido,
  ep.unidade_medida,
  ep.bloqueado,
  CASE
    WHEN ep.id_entrada IS NULL OR btrim(ep.id_entrada) = '' THEN 'sem_id_entrada'
    WHEN ep.saldo_inicial < 0 THEN 'saldo_inicial_negativo'
    WHEN ep.saldo_final < 0 THEN 'saldo_final_negativo'
    WHEN ep.saldo_final > ep.saldo_inicial
         AND round((ep.saldo_final - ep.saldo_inicial)::numeric, 3) > GREATEST(0, ae.ajustes_embalado_aumentos) + 0.001
      THEN 'saldo_final_excede_inicial_nao_justificado_por_ajustes'
    WHEN ep.saldo_final > ep.saldo_inicial
         AND round((ep.saldo_final - ep.saldo_inicial)::numeric, 3) > GREATEST(0, ae.ajustes_embalado_liquido) + 0.001
      THEN 'saldo_final_excede_inicial_verificar_ajustes_liquidos'
    WHEN ep.produto_id IS NULL THEN 'sem_produto_id'
    WHEN ep.cliente_id IS NULL THEN 'sem_cliente_id'
  END AS tipo_inconsistencia
FROM estoque_produtos ep
JOIN ajustes_embalado ae ON ae.estoque_produtos_id = ep.id
WHERE ep.id_entrada IS NULL OR btrim(ep.id_entrada) = ''
   OR ep.saldo_inicial < 0
   OR ep.saldo_final < 0
   OR (
     ep.saldo_final > ep.saldo_inicial
     AND round((ep.saldo_final - ep.saldo_inicial)::numeric, 3) > GREATEST(0, ae.ajustes_embalado_liquido) + 0.001
   )
   OR ep.produto_id IS NULL
   OR ep.cliente_id IS NULL
ORDER BY tipo_inconsistencia, ep.id;

-- [2.07] Integridade de bloqueio de lotes (076) — análise do histórico completo
-- LIMITAÇÃO DOCUMENTADA DO SCHEMA ATUAL (migration 076):
--   O banco atual implementa bloqueio BINÁRIO por lote inteiro (estoque_produtos.bloqueado
--   boolean; t_estoque_bloqueios não possui coluna de quantidade parcialmente bloqueada —
--   sua coluna saldo_final é apenas snapshot do saldo do lote no momento do evento).
--   Portanto, não há dados suficientes no banco atual para calcular saldo bloqueado parcial
--   em quantidade (kg/L). Esta consulta audita integralmente o histórico de transições
--   (BLOQUEIO=+1 / DESBLOQUEIO=-1), detectando:
--     (a) registros órfãos em t_estoque_bloqueios;
--     (b) eventos com tipo_evento inválido (diferente de BLOQUEIO ou DESBLOQUEIO);
--     (c) sequências inválidas de eventos no histórico completo;
--     (d) saldo acumulado de eventos (0 ou 1) divergente de estoque_produtos.bloqueado
--         ou lote contendo eventos inválidos no histórico.
WITH historico_ordenado AS (
  SELECT
    b.id,
    b.estoque_produtos_id,
    b.tipo_evento,
    b.created_at,
    LAG(b.tipo_evento) OVER (
      PARTITION BY b.estoque_produtos_id
      ORDER BY b.created_at ASC, b.id ASC
    ) AS evento_anterior
  FROM t_estoque_bloqueios b
  WHERE b.tipo_evento IN ('BLOQUEIO', 'DESBLOQUEIO')
),
saldo_eventos AS (
  SELECT
    b.estoque_produtos_id,
    COUNT(*)::bigint AS total_eventos,
    COUNT(*) FILTER (WHERE b.tipo_evento IS NULL OR b.tipo_evento NOT IN ('BLOQUEIO', 'DESBLOQUEIO'))::bigint AS eventos_invalidos,
    SUM(
      CASE
        WHEN b.tipo_evento = 'BLOQUEIO' THEN 1
        WHEN b.tipo_evento = 'DESBLOQUEIO' THEN -1
        ELSE 0
      END
    )::bigint AS saldo_liquido_eventos
  FROM t_estoque_bloqueios b
  GROUP BY b.estoque_produtos_id
)
SELECT
  't_estoque_bloqueios.estoque_produtos_id_orfao'::text AS check_name,
  b.id::text AS registro_id,
  b.estoque_produtos_id::text AS ref_id,
  COALESCE(b.tipo_evento, 'NULL')::text AS detalhe
FROM t_estoque_bloqueios b
LEFT JOIN estoque_produtos ep ON ep.id = b.estoque_produtos_id
WHERE ep.id IS NULL
UNION ALL
SELECT
  't_estoque_bloqueios.tipo_evento_invalido'::text,
  b.id::text,
  b.estoque_produtos_id::text,
  format('tipo_evento=%s em %s', COALESCE(b.tipo_evento, 'NULL'), b.created_at)::text
FROM t_estoque_bloqueios b
WHERE b.tipo_evento IS NULL
   OR b.tipo_evento NOT IN ('BLOQUEIO', 'DESBLOQUEIO')
UNION ALL
SELECT
  't_estoque_bloqueios.sequencia_historica_invalida'::text,
  ho.id::text,
  ho.estoque_produtos_id::text,
  format('evento_anterior=%s -> atual=%s em %s', COALESCE(ho.evento_anterior, 'INICIO'), ho.tipo_evento, ho.created_at)::text
FROM historico_ordenado ho
WHERE (ho.evento_anterior IS NULL AND ho.tipo_evento = 'DESBLOQUEIO')
   OR (ho.evento_anterior = ho.tipo_evento)
UNION ALL
SELECT
  'estoque_produtos.bloqueado_divergente_do_historico_acumulado'::text,
  ep.id::text,
  COALESCE(ep.lote, '')::text,
  format(
    'ep.bloqueado=%s | saldo_liquido_eventos=%s | total_eventos=%s | eventos_invalidos=%s (schema 076: bloqueio binario, sem qtd parcial)',
    ep.bloqueado,
    COALESCE(se.saldo_liquido_eventos, 0),
    COALESCE(se.total_eventos, 0),
    COALESCE(se.eventos_invalidos, 0)
  )::text
FROM estoque_produtos ep
LEFT JOIN saldo_eventos se ON se.estoque_produtos_id = ep.id
WHERE COALESCE(se.eventos_invalidos, 0) > 0
   OR (COALESCE(se.saldo_liquido_eventos, 0) NOT IN (0, 1))
   OR (ep.bloqueado = true AND COALESCE(se.saldo_liquido_eventos, 0) <> 1)
   OR (ep.bloqueado = false AND COALESCE(se.saldo_liquido_eventos, 0) <> 0)
ORDER BY check_name, registro_id;

-- [2.08] Órfãos em t_estoque_ajustes_manuais (067)
SELECT 'ajustes.estoque_produtos_id' AS check_name, a.id::text AS registro_id, a.estoque_produtos_id::text AS orphan_fk, a.tipo_local AS detalhe
FROM t_estoque_ajustes_manuais a
LEFT JOIN estoque_produtos ep ON ep.id = a.estoque_produtos_id
WHERE a.estoque_produtos_id IS NOT NULL AND ep.id IS NULL
UNION ALL
SELECT 'ajustes.estoque_id_vs_legacy', a.id::text, a.estoque_id::text, a.tipo_local
FROM t_estoque_ajustes_manuais a
LEFT JOIN estoque_produtos ep ON ep.legacy_estoque_id = a.estoque_id
WHERE a.estoque_id IS NOT NULL AND ep.id IS NULL
UNION ALL
SELECT 'ajustes.vasilhame_id', a.id::text, a.vasilhame_id::text, a.vasilhame_placa
FROM t_estoque_ajustes_manuais a
LEFT JOIN t_vasilhames v ON v.id = a.vasilhame_id
WHERE a.vasilhame_id IS NOT NULL AND v.id IS NULL
UNION ALL
SELECT 'ajustes.tanka_id', a.id::text, a.tanka_id::text, a.tanka_codigo
FROM t_estoque_ajustes_manuais a
LEFT JOIN cadastro_tanka t ON t.id = a.tanka_id
WHERE a.tanka_id IS NOT NULL AND t.id IS NULL
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 3 — TANQUES (cadastro_tanka), DESCONTAMINAÇÕES E VASILHAMES
-- ============================================================================

-- [2.09] Órfãos e duplicidades em cadastro_tanka (049/050) + descontaminações
-- Regras de unicidade conforme migration 049:
--   - uq_cadastro_tanka_nome_norm: nome normalizado (trim, upper, sem acento) único global;
--   - uq_cadastro_tanka_itku_norm: codigo_itku normalizado único quando preenchido.
SELECT 'cadastro_tanka.cliente_id'::text AS check_name, t.id::text AS registro_id, t.cliente_id::text AS orphan_fk, COALESCE(t.nome, '')::text AS detalhe
FROM cadastro_tanka t
LEFT JOIN t_clientes c ON c.id = t.cliente_id
WHERE t.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 'cadastro_tanka.produto_id'::text, t.id::text, t.produto_id::text, COALESCE(t.nome, '')::text
FROM cadastro_tanka t
LEFT JOIN cadastro_produtos p ON p.id = t.produto_id
WHERE t.produto_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT
  'cadastro_tanka.nome_duplicado'::text,
  upper(btrim(translate(
    COALESCE(t.nome, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
  )))::text,
  COUNT(*)::text,
  string_agg(t.id::text, ', ' ORDER BY t.created_at NULLS LAST, t.id)::text
FROM cadastro_tanka t
GROUP BY upper(btrim(translate(
  COALESCE(t.nome, ''),
  'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
  'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
)))
HAVING COUNT(*) > 1
UNION ALL
SELECT
  'cadastro_tanka.codigo_itku_duplicado'::text,
  upper(btrim(translate(
    COALESCE(t.codigo_itku, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
  )))::text,
  COUNT(*)::text,
  string_agg(t.id::text, ', ' ORDER BY t.created_at NULLS LAST, t.id)::text
FROM cadastro_tanka t
WHERE t.codigo_itku IS NOT NULL AND btrim(t.codigo_itku) <> ''
GROUP BY upper(btrim(translate(
  COALESCE(t.codigo_itku, ''),
  'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
  'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
)))
HAVING COUNT(*) > 1
UNION ALL
SELECT 't_descontaminacoes.tanka_sem_cadastro'::text, d.id::text, COALESCE(d.tanka, '')::text, COALESCE(d.codigo_itku, '')::text
FROM t_descontaminacoes d
LEFT JOIN cadastro_tanka t ON lower(btrim(t.nome)) = lower(btrim(d.tanka))
WHERE t.id IS NULL
ORDER BY check_name, registro_id;

-- [2.10] Órfãos e valores negativos em t_vasilhames
SELECT 't_vasilhames.transbordo_id' AS check_name, v.id::text AS registro_id, v.transbordo_id::text AS orphan_fk, v.placa AS detalhe
FROM t_vasilhames v
LEFT JOIN t_transbordos tr ON tr.id = v.transbordo_id
WHERE v.transbordo_id IS NOT NULL AND tr.id IS NULL
UNION ALL
SELECT 't_vasilhames.produto_id', v.id::text, v.produto_id::text, v.produto_nome
FROM t_vasilhames v
LEFT JOIN cadastro_produtos p ON p.id = v.produto_id
WHERE v.produto_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT 't_vasilhames.cliente_id', v.id::text, v.cliente_id::text, v.cliente_nome
FROM t_vasilhames v
LEFT JOIN t_clientes c ON c.id = v.cliente_id
WHERE v.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_vasilhames.volume_ou_peso_negativo', v.id::text, COALESCE(v.volume::text, 'NULL'), format('peso_liq=%s', COALESCE(v.peso_liquido::text, 'NULL'))
FROM t_vasilhames v
WHERE COALESCE(v.volume, 0) < 0 OR COALESCE(v.peso_liquido, 0) < 0 OR COALESCE(v.peso_bruto, 0) < 0
ORDER BY check_name, registro_id;

-- [2.11] Órfãos em ind_lista_vasilhames e ind_composicao_vasilhame
SELECT 'ind_lista_vasilhames.production_id_orfao' AS check_name, v.id AS registro_id, v.production_id AS orphan_fk, v.container_number AS detalhe
FROM ind_lista_vasilhames v
LEFT JOIN ind_lista_producoes p ON p.id = v.production_id
WHERE v.production_id IS NOT NULL AND btrim(v.production_id) <> '' AND p.id IS NULL
UNION ALL
SELECT 'ind_composicao_vasilhame.container_id_nulo', c.id, NULL, c.op_number
FROM ind_composicao_vasilhame c
WHERE c.container_id IS NULL OR btrim(c.container_id) = ''
UNION ALL
SELECT 'ind_composicao_vasilhame.container_id_orfao', c.id, c.container_id, c.op_number
FROM ind_composicao_vasilhame c
LEFT JOIN ind_lista_vasilhames v ON v.id = c.container_id
WHERE c.container_id IS NOT NULL AND btrim(c.container_id) <> '' AND v.id IS NULL
UNION ALL
SELECT 'ind_composicao_vasilhame.production_id_orfao', c.id, c.production_id, c.op_number
FROM ind_composicao_vasilhame c
LEFT JOIN ind_lista_producoes p ON p.id = c.production_id
WHERE c.production_id IS NOT NULL AND btrim(c.production_id) <> '' AND p.id IS NULL
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 4 — TRANSBORDOS E VALIDAÇÕES
-- ============================================================================

-- [2.12] Órfãos e duplicidades em t_transbordos
SELECT 't_transbordos.cliente_id' AS check_name, tr.id::text AS registro_id, tr.cliente_id::text AS orphan_fk, tr.codigo_transbordo AS detalhe
FROM t_transbordos tr
LEFT JOIN t_clientes c ON c.id = tr.cliente_id
WHERE tr.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_transbordos.produto_id', tr.id::text, tr.produto_id::text, tr.codigo_transbordo
FROM t_transbordos tr
LEFT JOIN cadastro_produtos p ON p.id = tr.produto_id
WHERE tr.produto_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT 't_transbordos.codigo_duplicado', tr.codigo_transbordo, COUNT(*)::text, ''
FROM t_transbordos tr
WHERE tr.codigo_transbordo IS NOT NULL AND btrim(tr.codigo_transbordo) <> ''
GROUP BY tr.codigo_transbordo
HAVING COUNT(*) > 1
ORDER BY check_name, registro_id;

-- [2.13] Órfãos em t_transbordo_validacoes e t_validacao_leituras (polimórfico)
SELECT 't_transbordo_validacoes.cliente_id' AS check_name, tv.id::text AS registro_id, tv.cliente_id::text AS orphan_fk, tv.status AS detalhe
FROM t_transbordo_validacoes tv
LEFT JOIN t_clientes c ON c.id = tv.cliente_id
WHERE tv.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_transbordo_validacoes.produto_id', tv.id::text, tv.produto_id::text, tv.status
FROM t_transbordo_validacoes tv
LEFT JOIN cadastro_produtos p ON p.id = tv.produto_id
WHERE tv.produto_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT 't_transbordo_validacoes.transbordo_id', tv.id::text, tv.transbordo_id::text, tv.status
FROM t_transbordo_validacoes tv
LEFT JOIN t_transbordos tr ON tr.id = tv.transbordo_id
WHERE tv.transbordo_id IS NOT NULL AND tr.id IS NULL
UNION ALL
SELECT 't_transbordo_validacoes.entrada_id_vs_ep', tv.id::text, tv.entrada_id::text, tv.status
FROM t_transbordo_validacoes tv
WHERE tv.entrada_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM estoque_produtos ep WHERE ep.legacy_entrada_id = tv.entrada_id
  )
UNION ALL
SELECT 't_validacao_leituras.validacao_id_orfao', vl.id::text, vl.validacao_id, vl.modulo
FROM t_validacao_leituras vl
WHERE (vl.modulo = 'transbordo' AND NOT EXISTS (
         SELECT 1 FROM t_transbordo_validacoes tv WHERE tv.id::text = vl.validacao_id
       ))
   OR (vl.modulo = 'industrializacao' AND NOT EXISTS (
         SELECT 1 FROM ind_validacoes iv WHERE iv.id = vl.validacao_id
       ))
UNION ALL
SELECT 't_validacao_leituras.usuario_id_orfao', vl.id::text, vl.usuario_id, vl.modulo
FROM t_validacao_leituras vl
LEFT JOIN ind_lista_usuarios u ON u.id = vl.usuario_id
WHERE u.id IS NULL
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 5 — SAÍDAS, AGENDAMENTOS, CARREGAMENTOS, LEITURAS E HISTÓRICO
-- ============================================================================

-- [2.14] Órfãos, duplicidades e destinos não cadastrados em t_saidas
SELECT 't_saidas.cliente_id' AS check_name, s.id::text AS registro_id, s.cliente_id::text AS orphan_fk, s.codigo AS detalhe
FROM t_saidas s
LEFT JOIN t_clientes c ON c.id = s.cliente_id
WHERE s.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_saidas.destino_nao_cadastrado', s.id::text, s.destino, s.codigo
FROM t_saidas s
LEFT JOIN t_saida_destinos d ON lower(btrim(d.nome)) = lower(btrim(s.destino))
WHERE s.destino IS NOT NULL AND btrim(s.destino) <> '' AND d.id IS NULL
UNION ALL
SELECT 't_saidas.codigo_duplicado', s.codigo, COUNT(*)::text, ''
FROM t_saidas s
WHERE s.codigo IS NOT NULL AND btrim(s.codigo) <> ''
GROUP BY s.codigo
HAVING COUNT(*) > 1
ORDER BY check_name, registro_id;

-- [2.15] Órfãos e conflitos em t_agendamentos_carregamento, t_saida_leituras e histórico de tanque
SELECT 'agendamentos.saida_id' AS check_name, a.id::text AS registro_id, a.saida_id::text AS orphan_fk, a.status AS detalhe
FROM t_agendamentos_carregamento a
LEFT JOIN t_saidas s ON s.id = a.saida_id
WHERE a.saida_id IS NOT NULL AND s.id IS NULL
UNION ALL
SELECT 'agendamentos.cliente_id', a.id::text, a.cliente_id::text, a.status
FROM t_agendamentos_carregamento a
LEFT JOIN t_clientes c ON c.id = a.cliente_id
WHERE a.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_saida_leituras.saida_id', sl.id::text, sl.saida_id::text, sl.modulo
FROM t_saida_leituras sl
LEFT JOIN t_saidas s ON s.id = sl.saida_id
WHERE s.id IS NULL
UNION ALL
SELECT 't_saida_leituras.usuario_id', sl.id::text, sl.usuario_id, sl.modulo
FROM t_saida_leituras sl
LEFT JOIN ind_lista_usuarios u ON u.id = sl.usuario_id
WHERE u.id IS NULL
UNION ALL
SELECT 't_saida_validacao_hist.source_saida_id', h.tank_key, h.source_saida_id::text, COALESCE(h.source_saida_codigo, '')
FROM t_saida_validacao_historico_tanque h
LEFT JOIN t_saidas s ON s.id = h.source_saida_id
WHERE h.source_saida_id IS NOT NULL AND s.id IS NULL
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 6 — RESERVAS DE MATERIAIS
-- ============================================================================

-- [2.16] Órfãos em t_material_reservas
SELECT 't_material_reservas.cliente_id' AS check_name, r.id::text AS registro_id, r.cliente_id::text AS orphan_fk, r.status AS detalhe
FROM t_material_reservas r
LEFT JOIN t_clientes c ON c.id = r.cliente_id
WHERE r.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_material_reservas.produto_id', r.id::text, r.produto_id::text, r.status
FROM t_material_reservas r
LEFT JOIN cadastro_produtos p ON p.id = r.produto_id
WHERE r.produto_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT 't_material_reservas.usuario_id', r.id::text, r.usuario_id, r.status
FROM t_material_reservas r
LEFT JOIN ind_lista_usuarios u ON u.id = r.usuario_id
WHERE r.usuario_id IS NOT NULL AND btrim(r.usuario_id) <> '' AND u.id IS NULL
ORDER BY check_name, registro_id;

-- [2.17] Inconsistências de reservas ativas (quantidade <= 0 ou lote bloqueado em estoque_produtos)
SELECT
  'reserva_ativa_lote_bloqueado' AS check_name,
  r.id::text AS reserva_id,
  r.chave,
  r.produto_codigo,
  r.lote,
  r.quantidade,
  r.unidade_medida,
  ep.id::text AS estoque_produtos_id,
  ep.bloqueio_motivo AS detalhe
FROM t_material_reservas r
JOIN estoque_produtos ep
  ON ep.bloqueado = true
  AND ep.lote IS NOT NULL
  AND lower(btrim(ep.lote)) = lower(btrim(r.lote))
  AND (
    (r.produto_id IS NOT NULL AND ep.produto_id = r.produto_id)
    OR (r.produto_codigo <> '' AND lower(btrim(COALESCE(ep.produto_codigo, ''))) = lower(btrim(r.produto_codigo)))
  )
WHERE r.status = 'ativa'
  AND r.chave NOT LIKE 'vasilhame||%'
UNION ALL
SELECT
  'reserva_ativa_quantidade_invalida',
  r.id::text,
  r.chave,
  r.produto_codigo,
  r.lote,
  r.quantidade,
  r.unidade_medida,
  NULL,
  'quantidade <= 0 com status ativa'
FROM t_material_reservas r
WHERE r.status = 'ativa'
  AND COALESCE(r.quantidade, 0) <= 0
ORDER BY check_name, reserva_id;


-- ============================================================================
-- BLOCO 7 — FILTRAÇÕES E ELEMENTOS FILTRANTES
-- ============================================================================

-- [2.18] Órfãos em t_filtracoes e consistência de t_elementos_filtrantes
SELECT 't_filtracoes.vasilhame_id' AS check_name, f.id::text AS registro_id, f.vasilhame_id::text AS orphan_fk, f.codigo AS detalhe
FROM t_filtracoes f
LEFT JOIN t_vasilhames v ON v.id = f.vasilhame_id
WHERE f.vasilhame_id IS NOT NULL AND v.id IS NULL
UNION ALL
SELECT 't_filtracoes.transbordo_id', f.id::text, f.transbordo_id::text, f.codigo
FROM t_filtracoes f
LEFT JOIN t_transbordos tr ON tr.id = f.transbordo_id
WHERE f.transbordo_id IS NOT NULL AND tr.id IS NULL
UNION ALL
SELECT 't_filtracoes.produto_id', f.id::text, f.produto_id::text, f.produto_nome
FROM t_filtracoes f
LEFT JOIN cadastro_produtos p ON p.id = f.produto_id
WHERE f.produto_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT 't_filtracoes.cliente_id', f.id::text, f.cliente_id::text, f.cliente_nome
FROM t_filtracoes f
LEFT JOIN t_clientes c ON c.id = f.cliente_id
WHERE f.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_filtracoes.filtro_id', f.id::text, f.filtro_id::text, f.filtro_codigo
FROM t_filtracoes f
LEFT JOIN t_elementos_filtrantes ef ON ef.id = f.filtro_id
WHERE f.filtro_id IS NOT NULL AND ef.id IS NULL
UNION ALL
SELECT 't_elementos_filtrantes.multiplos_em_uso', 'TOTAL_EM_USO', COUNT(*)::text, string_agg(codigo, ', ')
FROM t_elementos_filtrantes
WHERE status = 'Em uso'
HAVING COUNT(*) > 1
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 8 — PRODUÇÕES, PEDIDOS, RECEITAS, PROGRAMAÇÃO E BAIXAS/RETORNOS MP
-- ============================================================================

-- [2.19] Órfãos em ind_lista_producoes (recipe_id contra id e receita_id, order_id, complement_container_id)
SELECT
  'ind_lista_producoes.recipe_id_orfao' AS check_name,
  p.id AS registro_id,
  p.recipe_id AS orphan_fk,
  format('op=%s | produto=%s', COALESCE(p.op_number, ''), COALESCE(p.product, '')) AS detalhe
FROM ind_lista_producoes p
WHERE p.recipe_id IS NOT NULL
  AND btrim(p.recipe_id) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM receitas r WHERE r.id = p.recipe_id OR r.receita_id = p.recipe_id
  )
UNION ALL
SELECT
  'ind_lista_producoes.order_id_orfao',
  p.id,
  p.order_id,
  COALESCE(p.op_number, '')
FROM ind_lista_producoes p
LEFT JOIN cadastro_pedidos_ind o ON o.id = p.order_id
WHERE p.order_id IS NOT NULL AND btrim(p.order_id) <> '' AND o.id IS NULL
UNION ALL
SELECT
  'ind_lista_producoes.complement_container_id_orfao',
  p.id,
  p.complement_container_id,
  COALESCE(p.op_number, '')
FROM ind_lista_producoes p
LEFT JOIN ind_lista_vasilhames v ON v.id = p.complement_container_id
WHERE p.complement_container_id IS NOT NULL AND btrim(p.complement_container_id) <> '' AND v.id IS NULL
ORDER BY check_name, registro_id;

-- [2.20] Duplicidades em ind_lista_producoes (op_number não-TB e análise de lotes)
-- Notas:
--   - op_number possui índice único parcial uq_ind_lista_producoes_op_number (excl. TB%).
--   - lot NÃO possui constraint UNIQUE no banco atual; repetição de lote entre produtos
--     distintos é separada como informativa (não classificada como erro de mesmo produto).
SELECT
  'ind_lista_producoes.op_number_duplicado' AS check_name,
  op_number AS chave,
  COUNT(*)::bigint AS qtd,
  array_agg(id ORDER BY created_date NULLS LAST, id) AS ids
FROM ind_lista_producoes
WHERE op_number IS NOT NULL
  AND btrim(op_number) <> ''
  AND op_number NOT LIKE 'TB%'
GROUP BY op_number
HAVING COUNT(*) > 1
UNION ALL
SELECT
  'ind_lista_producoes.lot_duplicado_mesmo_produto',
  format('%s | %s', lower(btrim(COALESCE(product, ''))), lower(btrim(lot))),
  COUNT(*)::bigint,
  array_agg(id ORDER BY created_date NULLS LAST, id)
FROM ind_lista_producoes
WHERE lot IS NOT NULL
  AND btrim(lot) <> ''
  AND COALESCE(op_number, '') NOT LIKE 'TB%'
GROUP BY lower(btrim(COALESCE(product, ''))), lower(btrim(lot))
HAVING COUNT(*) > 1
UNION ALL
SELECT
  'ind_lista_producoes.lot_repetido_entre_produtos_distintos_INFO',
  lower(btrim(lot)),
  COUNT(*)::bigint,
  array_agg(format('%s (%s)', id, COALESCE(product, 'sem_produto')) ORDER BY created_date NULLS LAST, id)
FROM ind_lista_producoes
WHERE lot IS NOT NULL
  AND btrim(lot) <> ''
  AND COALESCE(op_number, '') NOT LIKE 'TB%'
GROUP BY lower(btrim(lot))
HAVING COUNT(DISTINCT lower(btrim(COALESCE(product, '')))) > 1
ORDER BY check_name, qtd DESC, chave;

-- [2.21] Integridade de receitas (pós-047: 1 linha por MP; referência por produto_acabado_id)
-- Evita falsos positivos entre produtos distintos com mesmo nome:
--   - Quando produto_acabado_id está preenchido, agrupa por (produto_acabado_id, revision_number).
--   - Quando produto_acabado_id é NULL (legado), agrupa por (code, product_name, client, revision_number).
--   - Verifica também duplicidade de linha_ordem na mesma (receita_id, revision_number) e FKs órfãs.
SELECT
  'receitas.familias_duplicadas_por_produto_acabado_id' AS check_name,
  produto_acabado_id::text AS chave,
  revision_number::text AS ref_extra,
  COUNT(DISTINCT receita_id)::bigint AS qtd,
  array_agg(DISTINCT receita_id) AS detalhe
FROM receitas
WHERE produto_acabado_id IS NOT NULL
GROUP BY produto_acabado_id, revision_number
HAVING COUNT(DISTINCT receita_id) > 1
UNION ALL
SELECT
  'receitas.familias_duplicadas_sem_produto_acabado_id',
  format('%s|%s|%s', lower(btrim(COALESCE(code, ''))), lower(btrim(product_name)), lower(btrim(COALESCE(client, '')))),
  revision_number::text,
  COUNT(DISTINCT receita_id)::bigint,
  array_agg(DISTINCT receita_id)
FROM receitas
WHERE produto_acabado_id IS NULL
GROUP BY lower(btrim(COALESCE(code, ''))), lower(btrim(product_name)), lower(btrim(COALESCE(client, ''))), revision_number
HAVING COUNT(DISTINCT receita_id) > 1
UNION ALL
SELECT
  'receitas.linhas_duplicadas_mesma_ordem',
  receita_id,
  format('rev=%s | ordem=%s', revision_number, linha_ordem),
  COUNT(*)::bigint,
  array_agg(id)
FROM receitas
GROUP BY receita_id, revision_number, linha_ordem
HAVING COUNT(*) > 1
UNION ALL
SELECT
  'receitas.sem_produto_acabado_id_INFO',
  receita_id,
  revision_number::text,
  COUNT(*)::bigint,
  array_agg(DISTINCT COALESCE(code, '') || ':' || COALESCE(product_name, ''))
FROM receitas
WHERE produto_acabado_id IS NULL
GROUP BY receita_id, revision_number
UNION ALL
SELECT
  'receitas.produto_acabado_id_orfao',
  r.id,
  r.produto_acabado_id::text,
  1::bigint,
  ARRAY[COALESCE(r.product_name, '')]
FROM receitas r
LEFT JOIN cadastro_produtos p ON p.id = r.produto_acabado_id
WHERE r.produto_acabado_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT
  'receitas.materia_prima_id_orfao',
  r.id,
  r.materia_prima_id::text,
  1::bigint,
  ARRAY[COALESCE(r.mp_name, '')]
FROM receitas r
LEFT JOIN cadastro_produtos p ON p.id = r.materia_prima_id
WHERE r.materia_prima_id IS NOT NULL AND p.id IS NULL
ORDER BY check_name, chave, ref_extra;

-- [2.22] Órfãos em ind_retornos_perdas (contra estoque_produtos pós-065), ind_programacao_demanda e pedidos
SELECT
  'ind_retornos_perdas.stock_produto_id_orfao' AS check_name,
  m.id AS registro_id,
  m.stock_produto_id::text AS orphan_fk,
  COALESCE(m.entry_id, '') AS detalhe
FROM ind_retornos_perdas m
LEFT JOIN estoque_produtos ep ON ep.id = m.stock_produto_id
WHERE m.stock_produto_id IS NOT NULL AND ep.id IS NULL
UNION ALL
SELECT
  'ind_retornos_perdas.stock_id_sem_correspondencia_ep',
  m.id,
  m.stock_id,
  COALESCE(m.entry_id, '')
FROM ind_retornos_perdas m
WHERE m.stock_id IS NOT NULL
  AND btrim(m.stock_id) <> ''
  AND m.stock_produto_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM estoque_produtos ep WHERE ep.legacy_mp_id_text = m.stock_id
  )
UNION ALL
SELECT
  'ind_programacao_demanda.order_id_orfao',
  pd.id,
  pd.order_id,
  pd.product
FROM ind_programacao_demanda pd
LEFT JOIN cadastro_pedidos_ind o ON o.id = pd.order_id
WHERE pd.order_id IS NOT NULL AND btrim(pd.order_id) <> '' AND o.id IS NULL
UNION ALL
SELECT
  'cadastro_pedidos_ind.volume_negativo',
  o.id,
  COALESCE(o.order_number, ''),
  format('ordered=%s | produced=%s | pending=%s', o.volume_ordered, o.volume_produced, o.volume_pending)
FROM cadastro_pedidos_ind o
WHERE COALESCE(o.volume_ordered, 0) < 0
   OR COALESCE(o.volume_produced, 0) < 0
   OR COALESCE(o.volume_pending, 0) < 0
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 9 — MISTURADORES (077) E CONSISTÊNCIA MISTURADOR × CLIENTE
-- ============================================================================

-- [2.23] Integridade de ind_misturadores e associações com ind_lista_producoes / t_clientes
SELECT
  'producao.misturador_nao_cadastrado' AS check_name,
  p.id AS registro_id,
  p.misturador AS valor,
  format('op=%s | cliente=%s', COALESCE(p.op_number, ''), COALESCE(p.client, '')) AS detalhe
FROM ind_lista_producoes p
LEFT JOIN ind_misturadores m
  ON lower(btrim(m.nome)) = lower(btrim(p.misturador))
WHERE p.misturador IS NOT NULL
  AND btrim(p.misturador) <> ''
  AND m.id IS NULL
UNION ALL
SELECT
  'producao.misturador_cliente_inconsistente',
  p.id,
  p.misturador,
  format('op=%s | cliente_op=%s | cliente_misturador=%s', COALESCE(p.op_number, ''), COALESCE(p.client, ''), m.cliente)
FROM ind_lista_producoes p
JOIN ind_misturadores m
  ON lower(btrim(m.nome)) = lower(btrim(p.misturador))
WHERE p.misturador IS NOT NULL
  AND btrim(p.misturador) <> ''
  AND m.cliente IS NOT NULL
  AND btrim(m.cliente) <> ''
  AND lower(btrim(COALESCE(p.client, ''))) <> lower(btrim(m.cliente))
UNION ALL
SELECT
  'ind_misturadores.cliente_sem_t_clientes',
  m.id::text,
  m.nome,
  m.cliente
FROM ind_misturadores m
LEFT JOIN t_clientes c
  ON lower(btrim(c.nome)) = lower(btrim(m.cliente))
WHERE m.cliente IS NOT NULL
  AND btrim(m.cliente) <> ''
  AND c.id IS NULL
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 10 — CONTROLE DE QUALIDADE, CHECKLISTS E ETIQUETAS
-- ============================================================================

-- [2.24] Órfãos em resultados_cq e checklist_op (separando NULL de órfão real)
SELECT 'resultados_cq.production_id_nulo' AS check_name, q.id AS registro_id, NULL::text AS orphan_fk, COALESCE(q.op_number, '') AS detalhe
FROM resultados_cq q
WHERE q.production_id IS NULL OR btrim(q.production_id) = ''
UNION ALL
SELECT 'resultados_cq.production_id_orfao', q.id, q.production_id, COALESCE(q.op_number, '')
FROM resultados_cq q
LEFT JOIN ind_lista_producoes p ON p.id = q.production_id
WHERE q.production_id IS NOT NULL AND btrim(q.production_id) <> '' AND p.id IS NULL
UNION ALL
SELECT 'checklist_op.production_id_nulo', c.id, NULL, COALESCE(c.op_number, '')
FROM checklist_op c
WHERE c.production_id IS NULL OR btrim(c.production_id) = ''
UNION ALL
SELECT 'checklist_op.production_id_orfao', c.id, c.production_id, COALESCE(c.op_number, '')
FROM checklist_op c
LEFT JOIN ind_lista_producoes p ON p.id = c.production_id
WHERE c.production_id IS NOT NULL AND btrim(c.production_id) <> '' AND p.id IS NULL
UNION ALL
SELECT 'checklist_op.recipe_id_orfao', c.id, c.recipe_id, COALESCE(c.op_number, '')
FROM checklist_op c
WHERE c.recipe_id IS NOT NULL
  AND btrim(c.recipe_id) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM receitas r WHERE r.id = c.recipe_id OR r.receita_id = c.recipe_id
  )
UNION ALL
SELECT 'checklist_op.usuario_id_orfao', c.id, c.usuario_id, COALESCE(c.usuario_nome, '')
FROM checklist_op c
LEFT JOIN ind_lista_usuarios u ON u.id = c.usuario_id
WHERE c.usuario_id IS NOT NULL AND btrim(c.usuario_id) <> '' AND u.id IS NULL
ORDER BY check_name, registro_id;

-- [2.25] Duplicidades em cadastro_analises_metodologia e t_etiqueta_configs + órfãos de checklist expedição
SELECT 'cadastro_analises_metodologia.duplicado' AS check_name, lower(btrim(analysis_name)) AS chave, COUNT(*)::text AS detalhe
FROM cadastro_analises_metodologia
GROUP BY lower(btrim(analysis_name))
HAVING COUNT(*) > 1
UNION ALL
SELECT 't_etiqueta_configs.duplicado', format('%s|%s|%s', contexto, tipo, lower(btrim(cliente_nome))), COUNT(*)::text
FROM t_etiqueta_configs
GROUP BY contexto, tipo, lower(btrim(cliente_nome))
HAVING COUNT(*) > 1
UNION ALL
SELECT 't_etiqueta_configs.cliente_id_orfao', e.id::text, e.cliente_id::text
FROM t_etiqueta_configs e
LEFT JOIN t_clientes c ON c.id = e.cliente_id
WHERE e.cliente_id IS NOT NULL AND c.id IS NULL
UNION ALL
SELECT 't_checklist_expedicao_itens.cliente_id_orfao', i.id::text, i.cliente_id::text
FROM t_checklist_expedicao_itens i
LEFT JOIN t_clientes c ON c.id = i.cliente_id
WHERE c.id IS NULL
UNION ALL
SELECT 't_checklist_expedicao_config.cliente_id_orfao', cfg.cliente_id::text, cfg.cliente_id::text
FROM t_checklist_expedicao_config cfg
LEFT JOIN t_clientes c ON c.id = cfg.cliente_id
WHERE c.id IS NULL
UNION ALL
SELECT 't_checklist_expedicao_validade_destinos.destino_nao_cadastrado', vd.id::text, vd.destino
FROM t_checklist_expedicao_validade_destinos vd
LEFT JOIN t_saida_destinos d ON lower(btrim(d.nome)) = lower(btrim(vd.destino))
WHERE vd.destino IS NOT NULL AND btrim(vd.destino) <> '' AND d.id IS NULL
ORDER BY check_name, chave;


-- ============================================================================
-- BLOCO 11 — USUÁRIOS, SESSÕES, PERFIS E PERMISSÕES
-- ============================================================================

-- [2.26] Integridade de ind_lista_usuarios, sessions, perfis e permissões
-- Todos os 4 campos de saída são padronizados explicitamente como ::text em todos os UNION ALL.
SELECT
  'usuarios.perfil_id_orfao'::text AS check_name,
  u.id::text AS registro_id,
  u.perfil_id::text AS orphan_fk,
  COALESCE(u.usuario, '')::text AS detalhe
FROM ind_lista_usuarios u
LEFT JOIN perfis p ON p.id = u.perfil_id
WHERE u.perfil_id IS NOT NULL AND p.id IS NULL
UNION ALL
SELECT
  'usuarios.sem_perfil_id'::text,
  u.id::text,
  NULL::text,
  COALESCE(u.usuario, '')::text
FROM ind_lista_usuarios u
WHERE u.perfil_id IS NULL
UNION ALL
SELECT
  'usuarios.sem_senha_hash'::text,
  u.id::text,
  NULL::text,
  COALESCE(u.usuario, '')::text
FROM ind_lista_usuarios u
WHERE u.senha_hash IS NULL OR btrim(u.senha_hash) = ''
UNION ALL
SELECT
  'usuarios.login_duplicado'::text,
  lower(btrim(u.usuario))::text,
  COUNT(*)::text,
  string_agg(u.id::text, ', ' ORDER BY u.id::text)::text
FROM ind_lista_usuarios u
GROUP BY lower(btrim(u.usuario))
HAVING COUNT(*) > 1
UNION ALL
SELECT
  'sessions.user_id_orfao'::text,
  s.session_id::text,
  s.user_id::text,
  COALESCE(s.usuario, '')::text
FROM sessions s
LEFT JOIN ind_lista_usuarios u ON u.id = s.user_id
WHERE u.id IS NULL
UNION ALL
SELECT
  'sessions.ativa_de_usuario_inativo'::text,
  s.session_id::text,
  s.user_id::text,
  COALESCE(s.usuario, '')::text
FROM sessions s
JOIN ind_lista_usuarios u ON u.id = s.user_id
WHERE s.expires_at > now()
  AND lower(btrim(COALESCE(u.status, ''))) = 'inativo'
UNION ALL
SELECT
  'usuario_permissoes.usuario_id_orfao'::text,
  up.id::text,
  up.usuario_id::text,
  up.permissao_id::text
FROM usuario_permissoes up
LEFT JOIN ind_lista_usuarios u ON u.id = up.usuario_id
WHERE u.id IS NULL
UNION ALL
SELECT
  'usuario_permissoes.permissao_id_orfao'::text,
  up.id::text,
  up.permissao_id::text,
  up.usuario_id::text
FROM usuario_permissoes up
LEFT JOIN permissoes pm ON pm.id = up.permissao_id
WHERE pm.id IS NULL
UNION ALL
SELECT
  'perfil_permissoes.perfil_id_orfao'::text,
  pp.perfil_id::text,
  pp.permission_key::text,
  ''::text
FROM perfil_permissoes pp
LEFT JOIN perfis p ON p.id = pp.perfil_id
WHERE p.id IS NULL
UNION ALL
SELECT
  'perfil_modulos.perfil_id_orfao'::text,
  pm.perfil_id::text,
  pm.modulo::text,
  ''::text
FROM perfil_modulos pm
LEFT JOIN perfis p ON p.id = pm.perfil_id
WHERE p.id IS NULL
ORDER BY check_name, registro_id;


-- ============================================================================
-- BLOCO 12 — FATURAMENTO E CAPACIDADE NOMINAL DE VASILHAMES
-- ============================================================================

-- [2.27] Integridade de t_vasilhames_capacidade_nominal e tarifas vigentes atuais
SELECT 't_vasilhames_cap_nominal.vasilhame_id_orfao' AS check_name, cn.id::text AS registro_id, cn.vasilhame_id::text AS orphan_fk, cn.identity_key AS detalhe
FROM t_vasilhames_capacidade_nominal cn
LEFT JOIN t_vasilhames v ON v.id = cn.vasilhame_id
WHERE cn.vasilhame_id IS NOT NULL AND v.id IS NULL
UNION ALL
SELECT 't_vasilhames_cap_nominal.identity_key_duplicado', cn.identity_key, COUNT(*)::text, ''
FROM t_vasilhames_capacidade_nominal cn
GROUP BY cn.identity_key
HAVING COUNT(*) > 1
ORDER BY check_name, registro_id;

-- [2.28] Resumo das tarifas vigentes atuais (subsídio para migração para colunas de "01_clientes")
SELECT
  't_faturamento_tarifas' AS origem,
  vigencia_inicio,
  NULL::date AS vigencia_fim,
  NULL::numeric AS capacidade_litros,
  movimentacao_palete,
  armazenagem_tenda,
  armazenagem_patio,
  NULL::numeric AS tarifa_diaria,
  observacao
FROM t_faturamento_tarifas
UNION ALL
SELECT
  't_faturamento_tarifas_vasilhames',
  vigencia_inicio,
  vigencia_fim,
  capacidade_litros,
  NULL,
  NULL,
  NULL,
  tarifa_diaria,
  observacao
FROM t_faturamento_tarifas_vasilhames
ORDER BY origem, vigencia_inicio DESC, capacidade_litros;


-- ============================================================================
-- BLOCO 13 — CONTAGENS EXATAS DE BASELINE (ANTES × DEPOIS) POR DOMÍNIO
-- ============================================================================
-- Dividido por domínio para facilitar execução independente no SQL Editor.
-- Exclui tabelas já removidas na migration 065 (t_entradas, t_estoque, estoque_mp).

-- [2.29] Contagens — Plataforma / Auth / RBAC / Rate Limit (10 tabelas)
SELECT 'ind_lista_usuarios' AS tabela, COUNT(*)::bigint AS total FROM ind_lista_usuarios
UNION ALL SELECT 'sessions', COUNT(*) FROM sessions
UNION ALL SELECT 'perfis', COUNT(*) FROM perfis
UNION ALL SELECT 'perfil_permissoes', COUNT(*) FROM perfil_permissoes
UNION ALL SELECT 'perfil_modulos', COUNT(*) FROM perfil_modulos
UNION ALL SELECT 'perfil_auditoria', COUNT(*) FROM perfil_auditoria
UNION ALL SELECT 'permissoes', COUNT(*) FROM permissoes
UNION ALL SELECT 'usuario_permissoes', COUNT(*) FROM usuario_permissoes
UNION ALL SELECT 'rate_limit_attempts', COUNT(*) FROM rate_limit_attempts
UNION ALL SELECT 'rate_limit_logs', COUNT(*) FROM rate_limit_logs
ORDER BY 1;

-- [2.30] Contagens — Cadastros Centrais e Estoque Unificado (5 tabelas)
SELECT 'cadastro_produtos' AS tabela, COUNT(*)::bigint AS total FROM cadastro_produtos
UNION ALL SELECT 'cadastro_tanka', COUNT(*) FROM cadastro_tanka
UNION ALL SELECT 'estoque_produtos', COUNT(*) FROM estoque_produtos
UNION ALL SELECT 't_estoque_bloqueios', COUNT(*) FROM t_estoque_bloqueios
UNION ALL SELECT 't_estoque_ajustes_manuais', COUNT(*) FROM t_estoque_ajustes_manuais
ORDER BY 1;

-- [2.31] Contagens — Industrialização (16 tabelas)
SELECT 'ind_lista_producoes' AS tabela, COUNT(*)::bigint AS total FROM ind_lista_producoes
UNION ALL SELECT 'ind_transbordo_ind', COUNT(*) FROM ind_transbordo_ind
UNION ALL SELECT 'ind_lista_vasilhames', COUNT(*) FROM ind_lista_vasilhames
UNION ALL SELECT 'ind_composicao_vasilhame', COUNT(*) FROM ind_composicao_vasilhame
UNION ALL SELECT 'cadastro_pedidos_ind', COUNT(*) FROM cadastro_pedidos_ind
UNION ALL SELECT 'receitas', COUNT(*) FROM receitas
UNION ALL SELECT 'checklist_op', COUNT(*) FROM checklist_op
UNION ALL SELECT 'resultados_cq', COUNT(*) FROM resultados_cq
UNION ALL SELECT 'cadastro_analises', COUNT(*) FROM cadastro_analises
UNION ALL SELECT 'cadastro_analises_metodologia', COUNT(*) FROM cadastro_analises_metodologia
UNION ALL SELECT 'cadastro_equipamentolab', COUNT(*) FROM cadastro_equipamentolab
UNION ALL SELECT 'inventario', COUNT(*) FROM inventario
UNION ALL SELECT 'ind_retornos_perdas', COUNT(*) FROM ind_retornos_perdas
UNION ALL SELECT 'ind_programacao_demanda', COUNT(*) FROM ind_programacao_demanda
UNION ALL SELECT 'ind_validacoes', COUNT(*) FROM ind_validacoes
UNION ALL SELECT 'ind_misturadores', COUNT(*) FROM ind_misturadores
ORDER BY 1;

-- [2.32] Contagens — Transbordo, Logística, Checklists e Configurações (20 tabelas)
SELECT 't_clientes' AS tabela, COUNT(*)::bigint AS total FROM t_clientes
UNION ALL SELECT 't_descontaminacoes', COUNT(*) FROM t_descontaminacoes
UNION ALL SELECT 't_transbordos', COUNT(*) FROM t_transbordos
UNION ALL SELECT 't_vasilhames', COUNT(*) FROM t_vasilhames
UNION ALL SELECT 't_saidas', COUNT(*) FROM t_saidas
UNION ALL SELECT 't_elementos_filtrantes', COUNT(*) FROM t_elementos_filtrantes
UNION ALL SELECT 't_filtracoes', COUNT(*) FROM t_filtracoes
UNION ALL SELECT 't_material_reservas', COUNT(*) FROM t_material_reservas
UNION ALL SELECT 't_agendamentos_carregamento', COUNT(*) FROM t_agendamentos_carregamento
UNION ALL SELECT 't_saida_leituras', COUNT(*) FROM t_saida_leituras
UNION ALL SELECT 't_operadores', COUNT(*) FROM t_operadores
UNION ALL SELECT 't_etiqueta_configs', COUNT(*) FROM t_etiqueta_configs
UNION ALL SELECT 't_transbordo_validacoes', COUNT(*) FROM t_transbordo_validacoes
UNION ALL SELECT 't_validacao_leituras', COUNT(*) FROM t_validacao_leituras
UNION ALL SELECT 't_checklist_expedicao_itens', COUNT(*) FROM t_checklist_expedicao_itens
UNION ALL SELECT 't_checklist_expedicao_config', COUNT(*) FROM t_checklist_expedicao_config
UNION ALL SELECT 't_checklist_expedicao_validade_destinos', COUNT(*) FROM t_checklist_expedicao_validade_destinos
UNION ALL SELECT 't_saida_destinos', COUNT(*) FROM t_saida_destinos
UNION ALL SELECT 't_justificativas_atraso', COUNT(*) FROM t_justificativas_atraso
UNION ALL SELECT 't_saida_validacao_historico_tanque', COUNT(*) FROM t_saida_validacao_historico_tanque
ORDER BY 1;

-- [2.33] Contagens — Faturamento (3 tabelas)
SELECT 't_faturamento_tarifas' AS tabela, COUNT(*)::bigint AS total FROM t_faturamento_tarifas
UNION ALL SELECT 't_faturamento_tarifas_vasilhames', COUNT(*) FROM t_faturamento_tarifas_vasilhames
UNION ALL SELECT 't_vasilhames_capacidade_nominal', COUNT(*) FROM t_vasilhames_capacidade_nominal
ORDER BY 1;

-- [2.34] Contagens — Tabelas legadas/obsoletas (executar somente se listadas em [1.01])
-- SELECT 't_isotanques' AS tabela, COUNT(*)::bigint AS total FROM t_isotanques
-- UNION ALL SELECT 'ind_cadastro_tanka', COUNT(*) FROM ind_cadastro_tanka
-- UNION ALL SELECT 't_composicao_cargas', COUNT(*) FROM t_composicao_cargas
-- ORDER BY 1;
