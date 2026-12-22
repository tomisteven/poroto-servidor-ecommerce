const asyncHandler = require('../utils/asyncHandler');
const marketingService = require('../services/marketing.service');
const { logAudit } = require('../services/audit.service');

const listContacts = asyncHandler(async (req, res) => {
  const data = await marketingService.listContacts();
  res.json({
    success: true,
    data: {
      ...data,
      defaultTestEmail: req.user?.email || '',
    },
  });
});

const updateContact = asyncHandler(async (req, res) => {
  const contact = await marketingService.setContactStatus(req.body.email, req.body.status, {
    name: req.body.name || '',
  });
  await logAudit({
    req,
    action: 'marketing.contact.update',
    moduleName: 'marketing',
    entity: 'MarketingContact',
    entityId: contact.email,
    changes: { email: contact.email, status: contact.status },
  });
  res.json({ success: true, data: { contact } });
});

const sendTest = asyncHandler(async (req, res) => {
  const result = await marketingService.sendTestCampaign({
    campaign: req.body.campaign,
    testEmail: req.body.testEmail,
  });
  res.json({ success: true, data: result });
});

const sendCampaign = asyncHandler(async (req, res) => {
  const result = await marketingService.sendCampaignBatch({
    campaign: req.body.campaign,
    audience: req.body.audience,
    emails: req.body.emails,
    acknowledgeConsent: Boolean(req.body.acknowledgeConsent),
  });
  await logAudit({
    req,
    action: 'marketing.campaign.send',
    moduleName: 'marketing',
    entity: 'MarketingCampaign',
    changes: {
      subject: req.body.campaign?.subject || '',
      audience: req.body.audience,
      requested: req.body.emails?.length || 0,
      sent: result.sent,
      failed: result.failed,
      skipped: result.skipped,
    },
  });
  res.json({ success: true, data: result });
});

const unsubscribe = asyncHandler(async (req, res) => {
  const result = await marketingService.unsubscribeByToken(req.body.email, req.body.token);
  res.json({ success: true, data: result });
});

module.exports = {
  listContacts,
  updateContact,
  sendTest,
  sendCampaign,
  unsubscribe,
};
