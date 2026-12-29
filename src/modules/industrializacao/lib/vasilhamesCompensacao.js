/**
 * Entidades de vasilhame que registram, a cada gravação, como voltar ao valor
 * anterior. Use dentro de `comCompensacao` em fluxos que alteram vários
 * vasilhames: envase, transferência, edição e exclusão.
 *
 * A composição (ContainerOrigin) fica dentro do próprio registro do vasilhame,
 * então é restaurada por inteiro.
 */
function valoresAnteriores(row, patch) {
  const antes = {};
  for (const key of Object.keys(patch || {})) {
    if (key in row) antes[key] = row[key] ?? null;
  }
  return antes;
}

export function vasilhamesComDesfazer(entities, compensacao) {
  const { Container, ContainerOrigin } = entities;

  const lerObrigatorio = async (id) => {
    const row = await Container.get(id);
    if (!row?.id) {
      throw new Error('Vasilhame não encontrado. Atualize a página e tente novamente.');
    }
    return row;
  };

  const guardarComposicao = async (containerId) => {
    const row = await lerObrigatorio(containerId);
    compensacao.registrar(`composição de ${row.container_number || containerId}`, () =>
      Container.update(containerId, { composicao: row.composicao || [] })
    );
  };

  const guardarComposicaoDaOrigem = async (originId, containerId) => {
    const id = containerId || (await ContainerOrigin.get(originId))?.container_id;
    if (!id) {
      throw new Error('Composição do vasilhame não encontrada. Atualize a página.');
    }
    await guardarComposicao(id);
  };

  return {
    ...entities,
    Container: {
      ...Container,
      async update(id, patch) {
        const row = await lerObrigatorio(id);
        compensacao.registrar(`vasilhame ${row.container_number || id}`, () =>
          Container.update(id, valoresAnteriores(row, patch))
        );
        return Container.update(id, patch);
      },
      async create(payload) {
        const created = await Container.create(payload);
        if (!created?.id) {
          throw new Error('O vasilhame não foi confirmado pelo banco.');
        }
        compensacao.registrar(`criação de ${payload?.container_number || created.id}`, () =>
          Container.delete(created.id)
        );
        return created;
      },
      async delete(id) {
        const row = await lerObrigatorio(id);
        const result = await Container.delete(id);
        compensacao.registrar(`exclusão de ${row.container_number || id}`, () =>
          Container.create(row)
        );
        return result;
      },
    },
    ContainerOrigin: {
      ...ContainerOrigin,
      async create(payload) {
        await guardarComposicao(payload?.container_id);
        return ContainerOrigin.create(payload);
      },
      async update(id, patch) {
        await guardarComposicaoDaOrigem(id, patch?.container_id);
        return ContainerOrigin.update(id, patch);
      },
      async delete(id) {
        await guardarComposicaoDaOrigem(id);
        return ContainerOrigin.delete(id);
      },
      async deleteMany(query) {
        await guardarComposicao(query?.container_id);
        return ContainerOrigin.deleteMany(query);
      },
    },
  };
}
