const request = require('supertest');

describe('configuración de conexión a MongoDB', () => {
  afterEach(() => {
    delete process.env.MONGODB_MAX_POOL_SIZE;
    delete process.env.MONGODB_MAX_IDLE_TIME_MS;
    jest.resetModules();
  });

  it('usa un pool chico por defecto, apto para serverless', () => {
    const { connectionOptions } = require('../src/config/db');

    expect(connectionOptions()).toMatchObject({
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 5,
      minPoolSize: 0,
      maxIdleTimeMS: 30000,
      maxConnecting: 2,
    });
  });

  it('permite ajustar el pool con variables de entorno', () => {
    process.env.MONGODB_MAX_POOL_SIZE = '8';
    process.env.MONGODB_MAX_IDLE_TIME_MS = '15000';
    jest.resetModules();

    const { connectionOptions } = require('../src/config/db');

    expect(connectionOptions()).toMatchObject({
      maxPoolSize: 8,
      maxIdleTimeMS: 15000,
    });
  });

  it('ignora valores vacíos y usa los defaults', () => {
    process.env.MONGODB_MAX_POOL_SIZE = '';
    jest.resetModules();

    const { connectionOptions } = require('../src/config/db');

    expect(connectionOptions().maxPoolSize).toBe(5);
  });
});

describe('middleware de base de datos en la app', () => {
  let connectDB;
  let app;

  beforeEach(() => {
    jest.resetModules();
    connectDB = jest.fn().mockResolvedValue({});
    jest.doMock('../src/config/db', () => ({
      connectDB,
      disconnectDB: jest.fn(),
      connectionOptions: jest.fn(() => ({})),
    }));
    app = require('../src/app');
  });

  afterEach(() => {
    jest.dontMock('../src/config/db');
    jest.resetModules();
  });

  it('no conecta a la base para rutas fuera de /api', async () => {
    const res = await request(app).get('/ruta-inexistente-xyz');

    expect(res.status).toBe(404);
    expect(connectDB).not.toHaveBeenCalled();
  });

  it('conecta a la base para rutas /api', async () => {
    const res = await request(app).get('/api/ruta-inexistente-xyz');

    expect(res.status).toBe(404);
    expect(connectDB).toHaveBeenCalledTimes(1);
  });
});
