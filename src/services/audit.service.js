const AuditLog = require('../models/AuditLog');

async function logAudit({ req, user, action, moduleName, entity, entityId, changes }) {
  try {
    const actor = user || req?.user;

    await AuditLog.create({
      user: actor?._id,
      userEmail: actor?.email || '',
      action,
      module: moduleName || 'general',
      entity: entity || '',
      entityId: entityId ? entityId.toString() : '',
      changes: changes || undefined,
      ip: req?.ip || '',
      userAgent: req?.get?.('user-agent') || '',
    });
  } catch (error) {
    // El log de auditoría nunca debe romper la operación principal.
    console.error('[audit] no se pudo registrar el evento:', error.message);
  }
}

module.exports = { logAudit };
