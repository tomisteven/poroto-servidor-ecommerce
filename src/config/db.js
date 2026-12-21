const os = require('os');
const mongoose = require('mongoose');
const env = require('./env');

// En Vercel el proceso puede reutilizarse entre invocaciones. Guardamos el estado
// de la conexión en globalThis para reutilizarla incluso si el módulo se reevalúa.
const CACHE_KEY = '__porotoMongoState';

function getState() {
  if (!globalThis[CACHE_KEY]) {
    globalThis[CACHE_KEY] = {
      connectionPromise: null,
      connectedUri: null,
      listenersRegistered: false,
    };
  }
  return globalThis[CACHE_KEY];
}

function registerConnectionListeners(state) {
  if (state.listenersRegistered) return;
  state.listenersRegistered = true;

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

function connectionOptions() {
  return {
    serverSelectionTimeoutMS: 10000,
    // Pool chico por instancia serverless: evita picos de cientos de conexiones
    // contra el límite de Atlas (500 en M0). Configurable por variables de entorno.
    maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
    minPoolSize: env.MONGODB_MIN_POOL_SIZE,
    maxIdleTimeMS: env.MONGODB_MAX_IDLE_TIME_MS,
    maxConnecting: env.MONGODB_MAX_CONNECTING,
    runtimeAdapters: { os },
  };
}

async function connectDB(uri = env.MONGODB_URI) {
  const state = getState();
  mongoose.set('strictQuery', true);
  registerConnectionListeners(state);

  if (mongoose.connection.readyState === 1) {
    if (!state.connectedUri || state.connectedUri === uri) {
      state.connectedUri = uri;
      return mongoose.connection;
    }
    await mongoose.disconnect();
    state.connectionPromise = null;
  }

  if (state.connectionPromise && state.connectedUri === uri) {
    if (mongoose.connection.readyState !== 0) return state.connectionPromise;
    state.connectionPromise = null;
  }

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    state.connectionPromise = null;
  }

  state.connectedUri = uri;
  state.connectionPromise = mongoose
    .connect(uri, connectionOptions())
    .then(() => mongoose.connection)
    .catch((error) => {
      state.connectionPromise = null;
      state.connectedUri = null;
      throw error;
    });

  return state.connectionPromise;
}

async function disconnectDB() {
  const state = getState();
  state.connectionPromise = null;
  state.connectedUri = null;
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB, connectionOptions };
