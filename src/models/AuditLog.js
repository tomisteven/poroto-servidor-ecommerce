const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const auditLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    userEmail: { type: String, trim: true, default: '' },
    action: { type: String, required: true, trim: true },
    module: { type: String, trim: true, default: 'general', index: true },
    entity: { type: String, trim: true, default: '' },
    entityId: { type: String, trim: true, default: '' },
    changes: { type: mongoose.Schema.Types.Mixed, default: undefined },
    ip: { type: String, trim: true, default: '' },
    userAgent: { type: String, trim: true, default: '' },
  },
  baseSchemaOptions
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
