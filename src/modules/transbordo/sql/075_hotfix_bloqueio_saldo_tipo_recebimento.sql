-- Hotfix: 01_estoque_produtos não tem mais a coluna embalado.
-- A RPC de saldo livre da saída passou a falhar com
-- "column e.embalado does not exist" ao gravar item embalado.
-- Identifica embalado só por tipo_recebimento = 'EMBALADO'.
-- Idempotente: seguro rodar no SQL Editor do ChemFlow.

create or replace function t_estoque_produtos_fqn()
returns text
language sql
stable
as $$
  select case
    when to_regclass('public."01_estoque_produtos"') is not null
      then 'public."01_estoque_produtos"'
    else 'public.estoque_produtos'
  end;
$$;

create or replace function t_bloqueio_saldo_lote_por_chave(
  p_chave text,
  p_produto_codigo text,
  p_lote text,
  p_unidade text,
  p_fallback_id uuid default null,
  p_fallback_nome text default null
) returns numeric
language plpgsql
stable
as $$
declare
  v_part text := split_part(coalesce(p_chave, ''), '||', 1);
  v_id uuid;
  v_nome text;
  v_unidade text := lower(trim(coalesce(nullif(p_unidade, ''), 'kg')));
  v_table text := t_estoque_produtos_fqn();
  v_total numeric := 0;
begin
  if to_regclass('public.t_estoque_bloqueios') is null then
    return 0;
  end if;

  if v_part ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    v_id := v_part::uuid;
    v_nome := nullif(trim(coalesce(p_fallback_nome, '')), '');
  elsif nullif(trim(v_part), '') is not null then
    v_id := null;
    v_nome := v_part;
  else
    v_id := p_fallback_id;
    v_nome := p_fallback_nome;
  end if;

  execute format($q$
    select coalesce(round(sum(bloqueado_linha)), 0)
    from (
      select
        case
          when exists (
            select 1
            from t_estoque_bloqueios b
            where b.tipo_evento = 'BLOQUEIO'
              and coalesce(b.ativo, false) = true
              and (
                b.estoque_produtos_id = e.id
                or (
                  b.legacy_estoque_id is not null
                  and e.legacy_estoque_id is not null
                  and b.legacy_estoque_id = e.legacy_estoque_id
                )
              )
              and coalesce(b.tipo_local, 'total') = 'total'
          )
          or (
            coalesce(e.bloqueado, false) = true
            and not exists (
              select 1
              from t_estoque_bloqueios b
              where b.tipo_evento = 'BLOQUEIO'
                and coalesce(b.ativo, false) = true
                and (
                  b.estoque_produtos_id = e.id
                  or (
                    b.legacy_estoque_id is not null
                    and e.legacy_estoque_id is not null
                    and b.legacy_estoque_id = e.legacy_estoque_id
                  )
                )
            )
          )
            then coalesce(e.saldo_final, 0)
          else least(
            coalesce(e.saldo_final, 0),
            coalesce((
              select sum(coalesce(b.quantidade_bloqueada, 0))
              from t_estoque_bloqueios b
              where b.tipo_evento = 'BLOQUEIO'
                and coalesce(b.ativo, false) = true
                and b.tipo_local = 'embalado'
                and (
                  b.estoque_produtos_id = e.id
                  or (
                    b.legacy_estoque_id is not null
                    and e.legacy_estoque_id is not null
                    and b.legacy_estoque_id = e.legacy_estoque_id
                  )
                )
            ), 0)
          )
        end as bloqueado_linha
      from %s e
      where e.origem = 'ARMAZENAGEM'
        and e.legacy_estoque_id is not null
        and upper(btrim(coalesce(e.tipo_recebimento, ''))) = 'EMBALADO'
        and t_norm_txt(e.produto_codigo) = t_norm_txt($1)
        and t_norm_txt(coalesce(e.lote, '')) = t_norm_txt(coalesce($2, ''))
        and lower(trim(coalesce(nullif(trim(e.unidade_medida), ''), 'kg'))) = $3
        and (
          (
            $4 is not null
            and (
              e.cliente_id = $4
              or (
                e.cliente_id is null
                and nullif(trim(coalesce($5, '')), '') is not null
                and t_norm_txt(e.cliente_nome) = t_norm_txt($5)
              )
            )
          )
          or (
            $4 is null
            and t_norm_txt(e.cliente_nome) = t_norm_txt($5)
          )
        )
    ) s
  $q$, v_table)
  into v_total
  using p_produto_codigo, p_lote, v_unidade, v_id, v_nome;

  return coalesce(v_total, 0);
end;
$$;

grant execute on function t_estoque_produtos_fqn() to anon, authenticated;
grant execute on function t_bloqueio_saldo_lote_por_chave(text, text, text, text, uuid, text) to anon, authenticated;

select pg_notify('pgrst', 'reload schema');
