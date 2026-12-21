-- A partir de 21/12/2026 o horário 16:30 deixa de ser agendável.
-- Dias anteriores continuam aceitando 16:30.
-- Atualizações de um 16:30 já existente (transporte, checklist, conclusão)
-- permanecem permitidas; mover ou reativar um agendamento para 16:30 é bloqueado.
-- Idempotente: seguro rodar no SQL Editor do ChemFlow.

create or replace function t_agendamentos_bloqueia_1630()
returns trigger
language plpgsql
as $$
begin
  if new.horario = '16:30'
     and new.data >= date '2026-12-21'
     and new.status = 'agendado'
     and (
       tg_op = 'INSERT'
       or old.horario is distinct from new.horario
       or old.data is distinct from new.data
       or old.status is distinct from 'agendado'
     )
  then
    raise exception 'Horário 16:30 indisponível a partir de 21/12/2026.';
  end if;
  return new;
end;
$$;

drop trigger if exists t_agendamentos_bloqueia_1630 on t_agendamentos_carregamento;
create trigger t_agendamentos_bloqueia_1630
  before insert or update on t_agendamentos_carregamento
  for each row execute function t_agendamentos_bloqueia_1630();
