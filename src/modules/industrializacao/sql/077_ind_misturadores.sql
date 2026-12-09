-- Cadastro de misturadores usados na produção (Industrialização)
-- Fonte única da lista em Painel → Configuração → Misturadores
-- Idempotente. Executar no SQL Editor do Supabase.

create extension if not exists "pgcrypto";

create or replace function t_set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create table if not exists ind_misturadores (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cliente text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ind_misturadores_nome_check check (length(btrim(nome)) > 0)
);

alter table ind_misturadores
  add column if not exists cliente text;

create unique index if not exists uq_ind_misturadores_nome_ci
  on ind_misturadores (lower(btrim(nome)));

drop trigger if exists ind_misturadores_set_updated_at on ind_misturadores;
create trigger ind_misturadores_set_updated_at
  before update on ind_misturadores
  for each row execute function t_set_updated_at();

alter table ind_misturadores enable row level security;

drop policy if exists t_anon_all_ind_misturadores on ind_misturadores;
create policy t_anon_all_ind_misturadores on ind_misturadores
  for all
  to anon, authenticated
  using (true)
  with check (true);

comment on table ind_misturadores is
  'Misturadores cadastrados para seleção ao iniciar uma ordem de produção.';

insert into ind_misturadores (nome, ativo)
select v.nome, true
from (values
  ('DIRETO'),
  ('A-11156-4'),
  ('B-11157-2'),
  ('C-07145-3'),
  ('D-TANKA 52'),
  ('E-TANKA53'),
  ('F-TANKA54')
) as v(nome)
where not exists (
  select 1
  from ind_misturadores m
  where lower(btrim(m.nome)) = lower(btrim(v.nome))
);

alter table ind_lista_producoes
  add column if not exists misturador text;

comment on column ind_lista_producoes.misturador is
  'Nome do misturador selecionado ao iniciar a produção.';

SELECT pg_notify('pgrst', 'reload schema');
