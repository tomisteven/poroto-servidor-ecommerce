const mongoose = require('mongoose');
const { baseSchemaOptions } = require('./base');

const schedulerLockSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    owner: { type: String, trim: true, default: '' },
    lockedUntil: { type: Date, default: null },
    lastRunAt: { type: Date, default: null },
    lastFinishedAt: { type: Date, default: null },
    lastStatus: {
      type: String,
      enum: ['running', 'success', 'failed', 'skipped'],
      default: 'running',
    },
    lastSummary: { type: mongoose.Schema.Types.Mixed, default: null },
    lastError: { type: String, trim: true, maxlength: 2000, default: '' },
  },
  baseSchemaOptions
);

module.exports = mongoose.model('SchedulerLock', schedulerLockSchema);
