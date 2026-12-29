const request = require('supertest');
const app = require('../src/app');

describe('SEO del subdominio de la API', () => {
  test('robots.txt bloquea el rastreo de toda la API', async () => {
    const response = await request(app).get('/robots.txt');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/plain/);
    expect(response.text).toMatch(/User-agent:\s*\*/i);
    expect(response.text).toMatch(/Disallow:\s*\/\s*(?:\n|$)/);
  });

  test('las respuestas de la API llevan X-Robots-Tag noindex', async () => {
    const response = await request(app).get('/');
    expect(response.status).toBe(404);
    expect(response.headers['x-robots-tag']).toContain('noindex');
    expect(response.headers['x-robots-tag']).toContain('nofollow');
  });
});
