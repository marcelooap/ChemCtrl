-- Impede que exclusão na tela de Filtração seja desfeita pelo sync/heal
-- de vasilhames (upsertFiltracaoForVasilhame).
-- Idempotente: pode rodar mais de uma vez com segurança.
-- Execute no: Supabase Dashboard → SQL Editor

alter table public."01_vasilhames"
  add column if not exists filtracao_omitida boolean not null default false;

comment on column public."01_vasilhames".filtracao_omitida is
  'Quando true, o tanque não volta automaticamente para t_filtracoes após exclusão na tela de Filtração. Limpo ao usar Enviar para Filtração.';

create index if not exists idx_01_vasilhames_filtracao_omitida
  on public."01_vasilhames" (filtracao_omitida)
  where filtracao_omitida = true;
