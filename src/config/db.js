const os = require('os');
const mongoose = require('mongoose');
const env = require('./env');

let connectionPromise = null;
let connectedUri = null;
let listenersRegistered = false;

function registerConnectionListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    console.log('[mongo] conectado');
  });
  mongoose.connection.on('error', (error) => {
    console.error('[mongo] error de conexión:', error.message);
  });
  mongoose.connection.on('disconnected', () => {
    console.warn('[mongo] conexión perdida');
  });
}

async function connectDB(uri = env.MONGODB_URI) {
  mongoose.set('strictQuery', true);
  registerConnectionListeners();

  if (mongoose.connection.readyState === 1) {
    if (!connectedUri || connectedUri === uri) {
      connectedUri = uri;
      return mongoose.connection;
    }
    await mongoose.disconnect();
    connectionPromise = null;
  }

  if (connectionPromise && connectedUri === uri) {
    if (mongoose.connection.readyState !== 0) return connectionPromise;
    connectionPromise = null;
  }

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    connectionPromise = null;
  }

  connectedUri = uri;
  connectionPromise = mongoose
    .connect(uri, {
      serverSelectionTimeoutMS: 10000,
      runtimeAdapters: { os },
    })
    .then(() => mongoose.connection)
    .catch((error) => {
      connectionPromise = null;
      connectedUri = null;
      throw error;
    });

  return connectionPromise;
}

async function disconnectDB() {
  connectionPromise = null;
  connectedUri = null;
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
