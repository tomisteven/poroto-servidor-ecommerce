const SubscriptionPaymentAttempt = require('../models/PaymentAttempt');
const subscriptionPayment = require('./subscriptionPayment.service');

function isSubscriptionPayment(payment) {
  const reference = String(payment?.external_reference || '');
  if (reference.startsWith('sub:')) return true;
  if (payment?.metadata?.subscriptionId) return true;
  return false;
}

async function hasSubscriptionAttempt(paymentId) {
  if (!paymentId) return false;
  return Boolean(await SubscriptionPaymentAttempt.exists({ paymentId: String(paymentId) }));
}

async function handlePreapproval(preapproval) {
  return subscriptionPayment.applyPreapprovalState(preapproval);
}

async function handleAuthorizedPayment(authorizedPayment) {
  return subscriptionPayment.handleAuthorizedPaymentData(authorizedPayment);
}

async function handlePayment(payment) {
  return subscriptionPayment.handlePaymentData(payment);
}

module.exports = {
  isSubscriptionPayment,
  hasSubscriptionAttempt,
  handlePreapproval,
  handleAuthorizedPayment,
  handlePayment,
};
