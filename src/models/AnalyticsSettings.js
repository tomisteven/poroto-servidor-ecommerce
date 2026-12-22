const mongoose = require('mongoose');

const analyticsSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'analytics' },
    excludedIps: { type: [String], default: [] },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

module.exports = mongoose.model('AnalyticsSettings', analyticsSettingsSchema);
