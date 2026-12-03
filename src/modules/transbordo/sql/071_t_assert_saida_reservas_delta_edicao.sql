-- Ao editar uma saída, quantidades já gravadas nos itens existentes não
-- precisam competir de novo pelo saldo (fisico/reserva).
-- Só o delta (item novo ou aumento) exige disponibilidade.
-- Isso permite adicionar itens (ex.: vasilhame) em saída validada ou
-- desvalidada sem rebloquear embalados já solicitados.
-- Idempotente: seguro rodar no SQL Editor do ChemFlow.

create or replace function t_assert_saida_reservas(
  p_saida_id uuid,
  p_cliente_id uuid,
  p_cliente_nome text,
  p_itens jsonb
) returns void
language plpgsql
as $$
declare
  v_item jsonb;
  v_chave text;
  v_chaves text[];
  v_reserva_id uuid;
  v_qtd numeric;
  v_disp numeric;
  v_fisico numeric;
  v_reservado numeric;
  v_bloqueio numeric;
  v_old_qty numeric;
  v_payload numeric;
  v_new_qty numeric;
  v_pendente boolean;
  v_nome text;
  v_old t_saidas;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    return;
  end if;

  select coalesce(array_agg(distinct item->>'reserva_chave'), '{}')
    into v_chaves
  from jsonb_array_elements(p_itens) item
  where coalesce(item->>'tipo', '') = 'embalado'
    and coalesce(item->>'reserva_chave', '') <> '';

  if v_chaves is not null then
    for v_chave in
      select c from unnest(v_chaves) as c order by c
    loop
      perform t_lock_chave_reserva(v_chave);
    end loop;
  end if;

  v_old := null;
  if p_saida_id is not null then
    select * into v_old from t_saidas where id = p_saida_id for update;
  end if;

  v_pendente := true;
  if v_old.id is not null then
    v_pendente := t_saida_pendente_baixa(
      v_old.validacao_modulos,
      v_old.enviado_ao_fiscal,
      v_old.status
    );
  end if;

  for v_item in select value from jsonb_array_elements(p_itens) loop
    if coalesce(v_item->>'tipo', '') <> 'embalado' then
      continue;
    end if;

    if coalesce((v_item->>'reserva_abatida')::boolean, false) then
      continue;
    end if;

    v_qtd := round(coalesce(nullif(v_item->>'quantidade_solicitada', '')::numeric, 0));
    if v_qtd <= 0 then
      continue;
    end if;

    v_chave := coalesce(v_item->>'reserva_chave', '');
    if v_chave = '' then
      raise exception 'Item embalado sem chave de reserva.';
    end if;

    if coalesce(v_item->>'reserva_id', '') <> '' and not coalesce((v_item->>'sem_reserva')::boolean, false) then
      v_reserva_id := (v_item->>'reserva_id')::uuid;
      perform 1 from t_material_reservas where id = v_reserva_id for update;

      select coalesce(round(quantidade), 0), coalesce(solicitante, cliente_nome, 'reserva')
        into v_disp, v_nome
      from t_material_reservas
      where id = v_reserva_id
        and status = 'ativa';

      if v_disp is null then
        raise exception 'A reserva selecionada não está mais ativa.';
      end if;

      select coalesce(round(sum(coalesce(nullif(it->>'quantidade_solicitada', '')::numeric, 0))), 0)
        into v_payload
      from jsonb_array_elements(p_itens) it
      where it->>'reserva_id' = v_reserva_id::text
        and coalesce(it->>'tipo', '') = 'embalado'
        and not coalesce((it->>'reserva_abatida')::boolean, false);

      v_old_qty := 0;
      if v_old.id is not null then
        select coalesce(round(sum(coalesce(nullif(it->>'quantidade_solicitada', '')::numeric, 0))), 0)
          into v_old_qty
        from jsonb_array_elements(coalesce(v_old.itens, '[]'::jsonb)) it
        where it->>'reserva_id' = v_reserva_id::text
          and coalesce(it->>'tipo', '') = 'embalado'
          and not coalesce((it->>'reserva_abatida')::boolean, false)
          and not coalesce((it->>'sem_reserva')::boolean, false);
      end if;

      -- Sem aumento desta reserva: mantém o que já estava na saída.
      if v_payload <= v_old_qty then
        continue;
      end if;

      v_new_qty := v_payload - v_old_qty;
      v_disp := v_disp - t_comprometido_reserva(v_reserva_id, p_saida_id);
      -- Pendente: a própria saída não está em comprometido; o saldo livre
      -- para o delta já desconta o que a saída já usava.
      if v_pendente then
        v_disp := v_disp - v_old_qty;
      end if;
      if v_new_qty > v_disp then
        raise exception 'A quantidade solicitada (%) excede o saldo da reserva % (%).',
          v_payload, v_nome, greatest(v_disp + case when v_pendente then v_old_qty else 0 end, 0);
      end if;
    else
      select coalesce(round(sum(coalesce(nullif(it->>'quantidade_solicitada', '')::numeric, 0))), 0)
        into v_payload
      from jsonb_array_elements(p_itens) it
      where coalesce(it->>'tipo', '') = 'embalado'
        and coalesce(it->>'reserva_chave', '') = v_chave
        and (
          coalesce((it->>'sem_reserva')::boolean, false)
          or coalesce(it->>'reserva_id', '') = ''
        )
        and not coalesce((it->>'reserva_abatida')::boolean, false);

      v_old_qty := 0;
      if v_old.id is not null then
        select coalesce(round(sum(
          case
            when coalesce(it->>'quantidade_carregada', '') <> '' then (it->>'quantidade_carregada')::numeric
            else coalesce(nullif(it->>'quantidade_solicitada', '')::numeric, 0)
          end
        )), 0)
          into v_old_qty
        from jsonb_array_elements(coalesce(v_old.itens, '[]'::jsonb)) it
        where coalesce(it->>'tipo', '') = 'embalado'
          and coalesce(it->>'reserva_chave', '') = v_chave
          and (
            coalesce((it->>'sem_reserva')::boolean, false)
            or coalesce(it->>'reserva_id', '') = ''
          )
          and not coalesce((it->>'reserva_abatida')::boolean, false);
      end if;

      -- Edição sem aumento do lote: não revalida saldo (add de outros itens ok).
      if v_payload <= v_old_qty then
        continue;
      end if;

      v_new_qty := v_payload - v_old_qty;
      v_fisico := t_fisico_embalado_por_chave(
        v_chave,
        v_item->>'produto_codigo',
        v_item->>'lote',
        coalesce(nullif(v_item->>'unidade', ''), 'kg'),
        p_cliente_id,
        p_cliente_nome
      );
      v_reservado := t_reservas_ativas_chave(v_chave);
      v_bloqueio := t_bloqueio_pendente_chave(v_chave, p_saida_id);

      if v_pendente then
        -- Estoque físico ainda inclui (ou deveria incluir) o saldo da própria
        -- saída; o disponível para o delta desconta o que já estava gravado.
        v_disp := v_fisico - v_reservado - v_bloqueio - v_old_qty;
      else
        -- Já baixada: físico já líquido da saída; disponível = sobra real.
        v_disp := v_fisico - v_reservado - v_bloqueio;
      end if;

      if v_new_qty > v_disp then
        raise exception 'A quantidade solicitada (%) excede o saldo disponível para saída sem reserva (%).',
          v_payload, greatest(round(v_disp + v_old_qty), 0);
      end if;
    end if;
  end loop;
end;
$$;

grant execute on function t_assert_saida_reservas(uuid, uuid, text, jsonb) to anon, authenticated;

select pg_notify('pgrst', 'reload schema');
