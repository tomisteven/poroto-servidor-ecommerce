// sanitize-html 2.19+ usa htmlparser2 12 y su árbol de dependencias, que se
// publica solo como ESM. Jest 29 corre los tests en CommonJS, así que esos
// paquetes se transforman con Babel (solo en tests; no afecta producción).
const ESM_PACKAGES = [
  'htmlparser2',
  'domutils',
  'domhandler',
  'dom-serializer',
  'domelementtype',
  'entities',
];

const transformIgnorePattern = new RegExp(
  `/node_modules/(?!(?:${ESM_PACKAGES.join('|')})/)`
);

module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/tests/e2e/'],
  clearMocks: true,
  transform: {
    '^.+\\.js$': [
      'babel-jest',
      { presets: [['@babel/preset-env', { targets: { node: 'current' } }]] },
    ],
  },
  transformIgnorePatterns: [transformIgnorePattern.source],
};
