/**
 * Helpers de paginação / projeção para listagens.
 */

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

export function clampPageSize(size, fallback = DEFAULT_PAGE_SIZE) {
  const n = Number(size);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(MAX_PAGE_SIZE, Math.floor(n));
}

/**
 * Calcula range PostgREST (from, to) inclusivo.
 */
export function pageRange(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  const size = clampPageSize(pageSize);
  const p = Math.max(1, Number(page) || 1);
  const from = (p - 1) * size;
  const to = from + size - 1;
  return { from, to, page: p, pageSize: size };
}

/** Colunas mínimas comuns para listagens (evitar select *). */
export const LIST_PROJECTIONS = {
  // raw_materials_used é necessário na lista: visualizar e cancelar OP usam o
  // registro da listagem; sem ele as MPs somem e o estoque não é devolvido.
  // volume_apontado/volume_pendente: necessários para isComplementPending (badge + ícone PackagePlus).
  Production: 'id,created_date,updated_date,op_number,misturador,product,client,lot,status,volume,density,mass,order_id,client_order,recipe_id,recipe_revision,end_time,invoiced,fractional_supply,complement_status,complement_packaging,complement_container_id,volume_apontado,volume_pendente,packaging_type,packaging_info,unit_price,total_value,raw_materials_used,public_token,bypass_qc,date,priority,start_time',
  RawMaterialStock: 'id,created_date,updated_date,entry_id,mp_code,mp_name,client,lot,current_stock,unit,status_wms,expiry_date',
  // Tabela unificada 01_vasilhames (Industrialização + Transbordo + composição JSONB).
  '01_vasilhames':
    'id,id_registro,origem,tipo_origem_cadastro,numero_op,production_id,transbordo_id,placa,barril,tipo,produto_id,produto_nome,produto_codigo,cliente_id,cliente_nome,lote,densidade,volume,capacidade,tara,peso_liquido,peso_bruto,lacres,eslinga,gps,menor_teste,observacao,status,data_saida,responsavel,fracionado,composicao,destino_index,original_package_qty,package_exits,created_by_id,created_at,updated_at',
  // Alias legado para listagens de Container (Industrialização) via 01_vasilhames.
  Container:
    'id,id_registro,created_at,updated_at,origem,tipo_origem_cadastro,numero_op,production_id,placa,barril,produto_nome,cliente_nome,volume,status,lote,peso_liquido,tipo,tara,composicao,original_package_qty,package_exits',
  Recipe: 'id,created_date,product_name,revision_number,client,status,price,density',
  Order: 'id,created_date,order_number,client,client_id,status,client_order,volume,priority',
  // ChemFlow / Transbordo
  '01_clientes': 'id,nome,created_at',
  t_clientes: 'id,nome,created_at',
  t_saidas:
    'id,created_at,codigo,data_solicitacao,data_programada,cliente_id,cliente_nome,status,modulo_origem,itens,validacao_modulos,enviado_ao_fiscal,destino,pedido_cliente,observacoes,quantidade_total,usuario_criador,usuario_responsavel',
  // Alias legado apontando para colunas canônicas de 01_vasilhames.
  t_vasilhames:
    'id,id_registro,created_at,updated_at,origem,tipo_origem_cadastro,transbordo_id,numero_op,placa,barril,tipo,produto_id,produto_nome,produto_codigo,cliente_id,cliente_nome,lote,densidade,volume,capacidade,tara,peso_liquido,peso_bruto,lacres,eslinga,gps,menor_teste,status,data_saida,responsavel,fracionado,composicao,destino_index,observacao,original_package_qty,package_exits',
  // Tabela unificada 01_transbordos (Industrialização + Transbordo)
  '01_transbordos':
    'id,created_at,updated_at,codigo_transbordo,origem_modulo,data,cliente_id,cliente_nome,produto_id,produto_nome,produto_codigo,densidade,volume_total,massa_total,operadores,hr_inicia,hr_final,observacoes,origens,destinos,operador_usuario_id,validacao,validado_por_id,validado_por_nome,validado_em,created_by_id,criado_por_nome',
  // Tabela dedicada 01_expedicao (Expedições)
  '01_expedicao':
    'id,created_at,updated_at,codigo_expedicao,transbordo_id,origem_modulo,data,cliente_id,cliente_nome,produto_id,produto_nome,produto_codigo,densidade,lote,placa,barril,motorista,tipo_embalagem,quantidade_embalagens,volume_por_embalagem,fracionado,volume_total,massa_total,tara,peso_liquido,peso_bruto,lacres,eslinga,gps,menor_teste,operadores,observacoes,origens,destinos,validacao,validado_por_id,validado_por_nome,validado_em,created_by_id,criado_por_nome',
  // Colunas reais de t_agendamentos_carregamento (saida_id singular; destino vem de t_saidas).
  // checklist_respostas (JSONB pesado) é carregado sob demanda ao abrir os detalhes.
  t_agendamentos_carregamento:
    'id,created_at,updated_at,data,horario,hora_carregamento,data_carregamento,status,saida_id,saida_codigo,cliente_id,cliente_nome,placa,motorista,transportadora,grupo_conclusao_id,operador_conclusao_nome,usuario_nome,justificativa_atraso_responsavel,justificativa_atraso_motivo,tipo,usuario_id,observacao,checklist_validado_em,checklist_operador_id,checklist_operador_nome',
};
