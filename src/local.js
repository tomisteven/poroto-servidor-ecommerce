const app = require('./app');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const cron = require('node-cron');
const orderService = require('./services/order.service');
const subscriptionScheduler = require('./services/subscriptionScheduler.service');

let server;

async function start() {
  try {
    await connectDB();
    server = app.listen(env.PORT, () => {
      console.log(`[api] escuchando en http://localhost:${env.PORT} (${env.NODE_ENV})`);
    });

    cron.schedule('*/10 * * * *', async () => {
      try {
        const expired = await orderService.expirePendingOrders();
        if (expired > 0) console.log(`[orders] ${expired} pedido(s) vencido(s) liberados`);
      } catch (error) {
        console.error('[orders] error al expirar pedidos:', error.message);
      }
    });

    if (env.SUBSCRIPTION_SCHEDULER_ENABLED) {
      cron.schedule(
        env.SUBSCRIPTION_SCHEDULER_CRON,
        async () => {
          try {
            const summary = await subscriptionScheduler.runSubscriptionScheduler();
            if (!summary.skipped) {
              console.log(
                `[subscriptions] scheduler OK: ${summary.cycles.created} ciclo(s), ` +
                  `${summary.dunning.retried} reintento(s), ${summary.dunning.pastDue} mora(s)`
              );
            }
          } catch (error) {
            console.error('[subscriptions] error en scheduler:', error.message);
          }
        },
        { timezone: env.SUBSCRIPTION_SCHEDULER_TIMEZONE }
      );
      console.log(
        `[subscriptions] scheduler diario configurado (${env.SUBSCRIPTION_SCHEDULER_CRON} ${env.SUBSCRIPTION_SCHEDULER_TIMEZONE})`
      );
    }
  } catch (error) {
    console.error('[api] no se pudo iniciar el servidor:', error.message);
    process.exit(1);
  }
}

async function shutdown(signal) {
  console.log(`\n[api] recibida señal ${signal}, cerrando...`);

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  await disconnectDB();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[api] unhandled rejection:', reason);
});

if (require.main === module) {
  start();
}

module.exports = { app, start };
