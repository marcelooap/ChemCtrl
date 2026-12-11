-- =============================================================================
-- 092_saneamento_auditoria_producao.sql
-- Saneamento determinístico e seguro das inconsistências comprovadas na
-- Auditoria Geral ChemCtrl (11/12/2026).
--
-- PARTE A: Correções 100% determinísticas (com backup prévio automático).
-- PARTE B: Itens que exigem confirmação física no pátio/gestão (comentados).
--
-- Idempotente. Execução transacional.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Backup automático dos registros afetados antes de qualquer UPDATE
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public._bkp_auditoria_20261211_estoque AS
SELECT * FROM public."01_estoque_produtos" WHERE false;

CREATE TABLE IF NOT EXISTS public._bkp_auditoria_20261211_vasilhames AS
SELECT * FROM public."01_vasilhames" WHERE false;

CREATE TABLE IF NOT EXISTS public._bkp_auditoria_20261211_transbordos AS
SELECT * FROM public."01_transbordos" WHERE false;

INSERT INTO public._bkp_auditoria_20261211_estoque
SELECT e.* FROM public."01_estoque_produtos" e
WHERE (e.origem = 'MATERIA_PRIMA' AND e.saldo_final > 0 AND e.produto_id IS NULL)
   OR e.id IN (264, 675, 320, 798, 644)
ON CONFLICT DO NOTHING;

INSERT INTO public._bkp_auditoria_20261211_vasilhames
SELECT v.* FROM public."01_vasilhames" v
WHERE v.tipo = 'IBC - 1.000 L'
   OR (v.origem = 'INDUSTRIALIZACAO' AND v.status = 'No Pátio' AND v.produto_id IS NULL)
   OR v.id_registro = 1720
ON CONFLICT DO NOTHING;

INSERT INTO public._bkp_auditoria_20261211_transbordos
SELECT t.* FROM public."01_transbordos" t
WHERE t.produto_id IS NULL
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- PARTE A.1 — AUD-HIGH-05: Backfill de produto_id em MATERIA_PRIMA com saldo > 0
-- (Respeita rigorosamente a regra: registros com saldo_final <= 0 mantêm produto_id NULL)
-- ---------------------------------------------------------------------------
UPDATE public."01_estoque_produtos" e
SET produto_id = p.id
FROM public."01_cadastro_produtos" p
WHERE e.origem = 'MATERIA_PRIMA'
  AND e.saldo_final > 0
  AND e.produto_id IS NULL
  AND nullif(trim(e.produto_codigo), '') IS NOT NULL
  AND lower(trim(e.produto_codigo)) = lower(trim(p.codigo));

UPDATE public."01_estoque_produtos" e
SET produto_id = p.id
FROM public."01_cadastro_produtos" p
WHERE e.origem = 'MATERIA_PRIMA'
  AND e.saldo_final > 0
  AND e.produto_id IS NULL
  AND nullif(trim(e.produto_nome), '') IS NOT NULL
  AND lower(trim(e.produto_nome)) = lower(trim(p.produto));

-- ---------------------------------------------------------------------------
-- PARTE A.2 — AUD-HIGH-05: Backfill de produto_id em 01_vasilhames (Ind. No Pátio)
-- e em 01_transbordos com match exato em 01_cadastro_produtos
-- ---------------------------------------------------------------------------
UPDATE public."01_vasilhames" v
SET produto_id = p.id
FROM public."01_cadastro_produtos" p
WHERE v.origem = 'INDUSTRIALIZACAO'
  AND v.status = 'No Pátio'
  AND v.produto_id IS NULL
  AND (
    (nullif(trim(v.produto_codigo), '') IS NOT NULL AND lower(trim(v.produto_codigo)) = lower(trim(p.codigo)))
    OR (nullif(trim(v.produto_nome), '') IS NOT NULL AND lower(trim(v.produto_nome)) = lower(trim(p.produto)))
  );

UPDATE public."01_transbordos" t
SET produto_id = p.id
FROM public."01_cadastro_produtos" p
WHERE t.produto_id IS NULL
  AND (
    (nullif(trim(t.produto_codigo), '') IS NOT NULL AND lower(trim(t.produto_codigo)) = lower(trim(p.codigo)))
    OR (nullif(trim(t.produto_nome), '') IS NOT NULL AND lower(trim(t.produto_nome)) = lower(trim(p.produto)))
  );

-- ---------------------------------------------------------------------------
-- PARTE A.3 — AUD-HIGH-06: Sanitização de tabs/espaços nos lotes id=264 e id=675
-- ---------------------------------------------------------------------------
UPDATE public."01_estoque_produtos"
SET lote = regexp_replace(trim(lote), '[\t\r\n]+', ' ', 'g')
WHERE lote IS NOT NULL
  AND lote <> regexp_replace(trim(lote), '[\t\r\n]+', ' ', 'g');

-- ---------------------------------------------------------------------------
-- PARTE A.4 — AUD-MED-02: Padronização 'IBC - 1.000 L' -> 'IBC – 1.000 L'
-- ---------------------------------------------------------------------------
UPDATE public."01_vasilhames"
SET tipo = 'IBC – 1.000 L'
WHERE tipo = 'IBC - 1.000 L';

-- ---------------------------------------------------------------------------
-- PARTE A.5 — AUD-CRIT-07: Encerrar registro zerado duplicado de TANKA 41 (id_registro 1720)
-- ---------------------------------------------------------------------------
UPDATE public."01_vasilhames"
SET status = 'Expedido',
    observacao = concat_ws(' | ', nullif(observacao, ''), '[Auditoria 2026-12-11] Registro zerado encerrado para eliminar duplicidade No Pátio em TANKA 41')
WHERE id_registro = 1720
  AND origem = 'INDUSTRIALIZACAO'
  AND status = 'No Pátio'
  AND coalesce(volume, 0) = 0;

-- ---------------------------------------------------------------------------
-- PARTE A.6 — AUD-HIGH-07: Sincronizar 3 lotes bloqueados legados (id=320, 798, 644)
-- Cria evento ativo em t_estoque_bloqueios quando 01_estoque_produtos.bloqueado = true
-- e saldo_final > 0 sem registro ativo correspondente.
-- ---------------------------------------------------------------------------
INSERT INTO public.t_estoque_bloqueios (
  estoque_produtos_id,
  legacy_estoque_id,
  legacy_mp_id_text,
  origem,
  modulo_origem,
  tipo_evento,
  motivo,
  produto_codigo,
  produto_nome,
  lote,
  saldo_final,
  tipo_local,
  quantidade_bloqueada,
  unidade,
  ativo,
  usuario_nome
)
SELECT
  e.id,
  e.legacy_estoque_id,
  e.legacy_mp_id_text,
  e.origem,
  CASE WHEN e.origem = 'MATERIA_PRIMA' THEN 'industrializacao' ELSE 'transbordo' END,
  'BLOQUEIO',
  '[Auditoria 2026-12-11] Sincronização de bloqueio legado pré-migration 089',
  e.produto_codigo,
  e.produto_nome,
  e.lote,
  e.saldo_final,
  'total',
  e.saldo_final,
  coalesce(e.unidade_medida, 'kg'),
  true,
  'Auditoria ChemCtrl'
FROM public."01_estoque_produtos" e
WHERE e.id IN (320, 798, 644)
  AND e.bloqueado IS TRUE
  AND e.saldo_final > 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.t_estoque_bloqueios b
    WHERE b.estoque_produtos_id = e.id
      AND b.tipo_evento = 'BLOQUEIO'
      AND b.ativo IS TRUE
  );

COMMIT;

-- =============================================================================
-- PARTE B — ITENS DEPENDENTES DE VALIDAÇÃO OPERACIONAL / GESTÃO EM CAMPO
-- (Revisar com a operação e executar em bloco separado após conferência física)
-- =============================================================================
--
-- 1) AUD-MED-01 — Tarifa de Faturamento de Vasilhames (vigencia_fim expirada em 2026-02-01):
--    UPDATE public.t_faturamento_tarifas_vasilhames
--    SET vigencia_fim = NULL
--    WHERE vigencia_inicio = '2026-02-01' AND vigencia_fim = '2026-02-01';
--
-- 2) AUD-CRIT-02 — REPCLEAN E813 (id=1024) e E814 (id=1025) zerados no banco mas em TANKA 34/32:
--    (Confirmar com a operação que os 30.000 L continuam nas Tankas 34 e 32 antes de rodar)
--    UPDATE public."01_estoque_produtos"
--    SET saldo_embalado = 0, saldo_tanque = 0, saldo_tanka = 15000
--    WHERE id IN (1024, 1025) AND saldo_final = 0;
--
-- 3) AUD-CRIT-07 — Conferir fisicamente no pátio:
--    - Vasilhame 14928-8 (id_registro=1705, RO SC F656): volume real é 355 L ou 5.000 L?
--    - TANKA 38: qual produto está fisicamente dentro (id_registro=1667 ÁCIDO ACÉTICO ou 1829 SISBRAX ACE 75)?
--
-- 4) AUD-CRIT-02 — Recálculo completo de saldo_final + split (embalado/tanque/tanka)
--    para os 47 lotes divergentes: após deploy do frontend com syncEstoqueSaldos()
--    corrigido (já incluindo 01_estoque_ajuste e splits), executar reconciliação
--    assistida lote a lote após conferência física dos produtos críticos
--    (METANOL, SCAVENREP O2BS, PROSOLV SI 9081, PROSOLV HS 8785, PROSOLV EB 7156,
--     ALCOOL ANIDRO, REPCLEAN, SISBRAX SCAVE O-39, TRIETILENOGLICOL).
-- =============================================================================
