require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Category = require('../src/models/Category');

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error('❌ MONGODB_URI no está definida en .env');
  process.exit(1);
}

async function main() {
  await mongoose.connect(MONGODB_URI);
  const resultado = await Category.deleteMany({});
  console.log(`✅ Categorías eliminadas: ${resultado.deletedCount}`);
  await mongoose.disconnect();
  console.log('🔌 Desconectado');
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
