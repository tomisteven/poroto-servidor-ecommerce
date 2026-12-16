const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const { MongoClient } = require('mongodb');
const { normalizeEmail, normalizeDni, normalizePhone } = require('../utils/identity');

async function ensureIndexes(db) {
  const users = db.collection('users');
  let indexes = [];
  try {
    indexes = await users.listIndexes().toArray();
  } catch (error) {
    indexes = [];
  }

  const emailIndex = indexes.find((index) => index.name === 'email_1');
  const emailIndexOk =
    emailIndex &&
    emailIndex.unique === true &&
    emailIndex.partialFilterExpression &&
    emailIndex.partialFilterExpression.email;

  if (emailIndex && !emailIndexOk) {
    console.log('[identity] eliminando índice email_1 anterior');
    await users.dropIndex('email_1');
  }
  if (!emailIndexOk) {
    await users.createIndex(
      { email: 1 },
      {
        name: 'email_1',
        unique: true,
        partialFilterExpression: { email: { $type: 'string' } },
      }
    );
    console.log('[identity] creado índice parcial único de email');
  }

  const indexNames = new Set(indexes.map((index) => index.name));
  if (!indexNames.has('phoneNormalized_1')) {
    await users.createIndex({ phoneNormalized: 1 }, { name: 'phoneNormalized_1' });
  }
  if (!indexNames.has('dniNormalized_1')) {
    await users.createIndex({ dniNormalized: 1 }, { name: 'dniNormalized_1' });
  }
}

async function backfillUsers(db) {
  const users = db.collection('users');
  let updated = 0;
  const cursor = users.find({});
  for await (const user of cursor) {
    const set = {};
    const unset = {};

    if (typeof user.email === 'string') {
      const email = normalizeEmail(user.email);
      if (email) set.email = email;
      else unset.email = '';
    }

    const phone = String(user.phone || '').trim();
    const phoneNormalized = normalizePhone(phone);
    if (phoneNormalized) set.phoneNormalized = phoneNormalized;
    else if (user.phoneNormalized !== undefined) unset.phoneNormalized = '';

    const dni = String(user.dni || '').trim();
    const dniNormalized = normalizeDni(dni);
    if (dniNormalized) set.dniNormalized = dniNormalized;
    else if (user.dniNormalized !== undefined) unset.dniNormalized = '';

    const update = {};
    if (Object.keys(set).length) update.$set = set;
    if (Object.keys(unset).length) update.$unset = unset;
    if (!update.$set && !update.$unset) continue;

    await users.updateOne({ _id: user._id }, update);
    updated += 1;
  }
  return updated;
}

async function backfillSubscriptions(db) {
  const subscriptions = db.collection('subscriptions');
  let updated = 0;
  const cursor = subscriptions.find({});
  for await (const subscription of cursor) {
    const contact = subscription.contact || {};
    const phoneNormalized = normalizePhone(contact.phone);
    const dniNormalized = normalizeDni(contact.dni);
    await subscriptions.updateOne(
      { _id: subscription._id },
      {
        $set: {
          'contact.phoneNormalized': phoneNormalized,
          'contact.dniNormalized': dniNormalized,
        },
      }
    );
    updated += 1;
  }
  return updated;
}

async function backfillOrders(db) {
  const orders = db.collection('orders');
  let updated = 0;
  const cursor = orders.find({});
  for await (const order of cursor) {
    const customer = order.customer || {};
    const phoneNormalized = normalizePhone(customer.phone);
    const dniNormalized = normalizeDni(customer.dni);
    await orders.updateOne(
      { _id: order._id },
      {
        $set: {
          'customer.phoneNormalized': phoneNormalized,
          'customer.dniNormalized': dniNormalized,
        },
      }
    );
    updated += 1;
  }
  return updated;
}

(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Falta MONGODB_URI');
  const client = new MongoClient(uri);
  await client.connect();
  try {
    const db = client.db();
    await ensureIndexes(db);
    const users = await backfillUsers(db);
    const subscriptions = await backfillSubscriptions(db);
    const orders = await backfillOrders(db);
    console.log(
      `[identity] backfill listo: ${users} usuarios, ${subscriptions} suscripciones, ${orders} pedidos`
    );
  } finally {
    await client.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
