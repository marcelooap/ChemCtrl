import i18n from './index';
export const PRODUCTION_STATUS_KEYS = {
    'Aguardando Início': 'production.status.waitingStart',
    'Em Produção': 'production.status.inProgress',
    Qualidade: 'production.status.quality',
    Envase: 'production.status.packaging',
    Finalizado: 'production.status.finished',
    Cancelado: 'production.status.cancelled',
};
export const ROLE_KEYS = {
    Administrador: 'users.roles.administrator',
    Supervisor: 'users.roles.supervisor',
    Operacional: 'users.roles.operational',
    Visualização: 'users.roles.viewOnly',
    'Cliente Externo': 'users.roles.externalClient',
};
export const USER_STATUS_KEYS = {
    Ativo: 'users.status.active',
    Inativo: 'users.status.inactive',
};
export const PACKAGING_TYPE_KEYS = {
    Contentor: 'packaging.container',
    'IBC – 1.000 L': 'packaging.ibc1000',
    'Tambor 200 L': 'packaging.drum200',
    Tankagem: 'packaging.tank',
};
export const CONTAINER_EVENT_KEYS = {
    Produção: 'containers.events.production',
    Transbordo: 'containers.events.transfer',
    Expedição: 'containers.events.shipping',
    Envase: 'containers.events.packaging',
    Retorno: 'containers.events.return',
};
export const INVENTORY_STATUS_KEYS = {
    Aberto: 'inventory.status.open',
    'Em andamento': 'inventory.status.inProgressDb',
    Finalizado: 'inventory.status.finishedDb',
};
export const STOCK_EXPIRY_STATUS_KEYS = {
    Vencido: 'clients.expiryStatus.expired',
    Válido: 'clients.expiryStatus.valid',
};
export const CONTAINER_STATUS_KEYS = {
    'No Pátio': 'containers.status.inYard',
    Expedido: 'containers.status.shipped',
};
export const STOCK_DESTINATION_KEYS = {
    'Perda em Processo': 'rawMaterialStock.destinations.processLoss',
    'Retorno de MP Não Aplicada': 'rawMaterialStock.destinations.unusedReturn',
};
export const TRANSFER_TYPE_KEYS = {
    Transbordo: 'transfer.destination.transfer',
    Expedição: 'transfer.destination.shipping',
};
export const EQUIPMENT_TYPE_KEYS = {
    Balança: 'quality.equipment.types.scale',
    pHmetro: 'quality.equipment.types.phMeter',
    Termômetro: 'quality.equipment.types.thermometer',
    Viscosímetro: 'quality.equipment.types.viscometer',
    Estufa: 'quality.equipment.types.oven',
    Mufla: 'quality.equipment.types.muffle',
    Agitador: 'quality.equipment.types.stirrer',
    Colorímetro: 'quality.equipment.types.colorimeter',
    Espectrofotômetro: 'quality.equipment.types.spectrophotometer',
    Densímetro: 'quality.equipment.types.densimeter',
    Refratômetro: 'quality.equipment.types.refractometer',
    Condutivímetro: 'quality.equipment.types.conductivityMeter',
    Titulador: 'quality.equipment.types.titulator',
    Microscópio: 'quality.equipment.types.microscope',
    Outro: 'quality.equipment.types.other',
};
export const EQUIPMENT_CALIBRATION_STATUS_KEYS = {
    sem_data: 'quality.equipment.calibrationStatus.noDate',
    vencido: 'quality.equipment.calibrationStatus.expired',
    vencer: 'quality.equipment.calibrationStatus.dueSoon',
    conforme: 'quality.equipment.calibrationStatus.compliant',
};
export const CYCLE_STATUS_KEYS = {
    'Encerrado p/ Transbordo': 'containers.cycleCard.closedByTransfer',
    Finalizado: 'production.status.finished',
    'Em andamento': 'containers.cycleCard.inProgress',
};
export const PRIORITY_KEYS = {
    Baixa: 'common.low',
    Média: 'common.medium',
    Alta: 'common.high',
};
export const ORDER_STATUS_KEYS = {
    Pendente: 'orders.status.pending',
    'Em produção': 'orders.status.inProduction',
    Finalizado: 'orders.status.finished',
    Parcial: 'orders.status.partial',
    Atrasado: 'orders.status.late',
};
export const QC_STATUS_KEYS = {
    Aprovado: 'quality.fields.approved',
    Reprovado: 'quality.fields.rejected',
    'Com Restrição': 'quality.fields.restricted',
    Pendente: 'quality.fields.pending',
};
export const USER_TYPE_KEYS = {
    interno: 'users.types.internal',
    externo: 'users.types.external',
};
export function translateDomainValue(map, value, fallback = '—') {
    if (!value)
        return fallback;
    const key = map[value];
    if (!key)
        return value;
    return i18n.t(key, { defaultValue: value });
}
export function translateProductionStatus(status) {
    return translateDomainValue(PRODUCTION_STATUS_KEYS, status);
}
export function translateRole(role) {
    return translateDomainValue(ROLE_KEYS, role);
}
export function translateUserStatus(status) {
    return translateDomainValue(USER_STATUS_KEYS, status);
}
export function translateUserType(type) {
    return translateDomainValue(USER_TYPE_KEYS, type);
}
export function translatePackagingType(type) {
    return translateDomainValue(PACKAGING_TYPE_KEYS, type);
}
export function translateContainerEvent(event) {
    return translateDomainValue(CONTAINER_EVENT_KEYS, event);
}
export function translateInventoryStatus(status) {
    return translateDomainValue(INVENTORY_STATUS_KEYS, status);
}
export function translateStockExpiryStatus(status) {
    return translateDomainValue(STOCK_EXPIRY_STATUS_KEYS, status);
}
export function translateContainerStatus(status) {
    return translateDomainValue(CONTAINER_STATUS_KEYS, status);
}
export function translatePriority(priority) {
    return translateDomainValue(PRIORITY_KEYS, priority);
}
export function translateOrderStatus(status) {
    return translateDomainValue(ORDER_STATUS_KEYS, status, translateProductionStatus(status));
}
export function translateStockDestination(destination) {
    return translateDomainValue(STOCK_DESTINATION_KEYS, destination);
}
export function translateTransferType(type) {
    return translateDomainValue(TRANSFER_TYPE_KEYS, type);
}
export function translateEquipmentType(type) {
    return translateDomainValue(EQUIPMENT_TYPE_KEYS, type);
}
export function translateEquipmentCalibrationStatus(key) {
    return translateDomainValue(EQUIPMENT_CALIBRATION_STATUS_KEYS, key);
}
export function translateCycleStatus(status) {
    return translateDomainValue(CYCLE_STATUS_KEYS, status);
}
export function translateQcStatus(status) {
    return translateDomainValue(QC_STATUS_KEYS, status);
}
export function translateCalibrationDueLabel(days) {
    if (days === null)
        return i18n.t('quality.equipment.calibrationStatus.noDate');
    if (days < 0)
        return i18n.t('quality.equipment.calibrationStatus.expiredDaysAgo', { days: Math.abs(days) });
    return i18n.t('quality.equipment.calibrationStatus.inDays', { days });
}
