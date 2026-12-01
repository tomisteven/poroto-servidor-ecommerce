/**
 * Script para recategorizar productos importados desde el POS.
 * Crea categorías jerárquicas para petshop y asigna cada producto a la correcta.
 * Uso: node src/scripts/recategorizar-productos.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Category = require('../src/models/Category');
const Product = require('../src/models/Product');

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error('❌ MONGODB_URI no está definida en .env');
  process.exit(1);
}

/**
 * Categorías del petshop: nombre, slug, descripción, orden, subcategorías
 */
const CATEGORIAS = [
  {
    name: 'Alimentos',
    slug: 'alimentos',
    description: 'Alimentos balanceados y comida para mascotas',
    order: 1,
    subcategorias: [
      { name: 'Perro', slug: 'alimentos-perro', description: 'Alimento para perros', order: 1 },
      { name: 'Gato', slug: 'alimentos-gato', description: 'Alimento para gatos', order: 2 },
      { name: 'Otros animales', slug: 'alimentos-otros', description: 'Alimento para otros animales', order: 3 },
    ],
  },
  {
    name: 'Accesorios',
    slug: 'accesorios',
    description: 'Collares, correas, camas, juguetes y más',
    order: 2,
    subcategorias: [
      { name: 'Collares y Correas', slug: 'collares-correas', description: 'Collares y correas para perros y gatos', order: 1 },
      { name: 'Camas', slug: 'camas', description: 'Camas, colchonetas y descansos', order: 2 },
      { name: 'Juguetes', slug: 'juguetes', description: 'Juguetes para mascotas', order: 3 },
      { name: 'Comederos y Bebederos', slug: 'comederos-bebederos', description: 'Comederos, bebederos y fuentes de agua', order: 4 },
    ],
  },
  {
    name: 'Higiene y Cuidado',
    slug: 'higiene-cuidado',
    description: 'Productos de higiene y cuidado para mascotas',
    order: 3,
    subcategorias: [
      { name: 'Champú y Acondicionador', slug: 'champu-acondicionador', description: 'Champús y acondicionadores para mascotas', order: 1 },
      { name: 'Cepillos y Peines', slug: 'cepillos-peines', description: 'Cepillos, peines y herramientas de cepillado', order: 2 },
      { name: 'Corte de Uñas', slug: 'corte-unas', description: 'Cortauñas y limas', order: 3 },
      { name: 'Control de Parásitos', slug: 'control-parasitos', description: 'Antiparasitarios, antipulgas, garrapatas', order: 4 },
    ],
  },
  {
    name: 'Salud y Bienestar',
    slug: 'salud-bienestar',
    description: 'Suplementos, vitaminas y productos de salud',
    order: 4,
    subcategorias: [
      { name: 'Suplementos y Vitaminas', slug: 'suplementos-vitaminas', description: 'Suplementos nutricionales y vitaminas', order: 1 },
      { name: 'Medicamentos', slug: 'medicamentos', description: 'Medicamentos de venta libre', order: 2 },
    ],
  },
  {
    name: 'Otros',
    slug: 'otros',
    description: 'Productos diversos',
    order: 5,
    subcategorias: [],
  },
];

/**
 * Mapea el nombre del producto a una categoría/subcategoría específica.
 * Retorna { categoria: 'nombreCategoria', subcategoria: 'nombreSubcategoria | null' }
 */
function clasificarProducto(nombre, descripcion = '', sku = '') {
  const texto = (nombre + ' ' + descripcion + ' ' + sku).toLowerCase();

  // Si es alimento de perro
  if (texto.includes('perro') || texto.includes('dog')) {
    return { categoria: 'Alimentos', subcategoria: 'Perro' };
  }

  // Si es alimento de gato
  if (texto.includes('gato') || texto.includes('cat') || texto.includes('gat')) {
    return { categoria: 'Alimentos', subcategoria: 'Gato' };
  }

  // Si es alimento de otros animales
  if (
    texto.includes('conejo') ||
    texto.includes('hamster') ||
    texto.includes('huron') ||
    texto.includes('ave') ||
    texto.includes('pajaro') ||
    texto.includes('pez')
  ) {
    return { categoria: 'Alimentos', subcategoria: 'Otros animales' };
  }

  // Accesorios
  if (texto.includes('collar') || texto.includes('correa') || texto.includes('arnes') || texto.includes('harness')) {
    return { categoria: 'Accesorios', subcategoria: 'Collares y Correas' };
  }
  if (texto.includes('cama') || texto.includes('colchon') || texto.includes('descanso') || texto.includes('cojin')) {
    return { categoria: 'Accesorios', subcategoria: 'Camas' };
  }
  if (texto.includes('juguet') || texto.includes('pelota') || texto.includes('hueso') || texto.includes('mordedor')) {
    return { categoria: 'Accesorios', subcategoria: 'Juguetes' };
  }
  if (texto.includes('comedero') || texto.includes('bebedero') || texto.includes('fuente')) {
    return { categoria: 'Accesorios', subcategoria: 'Comederos y Bebederos' };
  }

  // Higiene
  if (texto.includes('champu') || texto.includes('shampoo') || texto.includes('acondicionador')) {
    return { categoria: 'Higiene y Cuidado', subcategoria: 'Champú y Acondicionador' };
  }
  if (texto.includes('cepillo') || texto.includes('peine') || texto.includes('carda')) {
    return { categoria: 'Higiene y Cuidado', subcategoria: 'Cepillos y Peines' };
  }
  if (texto.includes('una') || texto.includes('uña') || texto.includes('corte')) {
    return { categoria: 'Higiene y Cuidado', subcategoria: 'Corte de Uñas' };
  }
  if (texto.includes('antiparasitario') || texto.includes('pulga') || texto.includes('garrapata') || texto.includes('antipulga')) {
    return { categoria: 'Higiene y Cuidado', subcategoria: 'Control de Parásitos' };
  }

  // Salud
  if (texto.includes('suplemento') || texto.includes('vitamina') || texto.includes('calcio')) {
    return { categoria: 'Salud y Bienestar', subcategoria: 'Suplementos y Vitaminas' };
  }
  if (texto.includes('medicamento') || texto.includes('medicina') || texto.includes('remedio')) {
    return { categoria: 'Salud y Bienestar', subcategoria: 'Medicamentos' };
  }

  // Default: Otros
  return { categoria: 'Otros', subcategoria: null };
}

async function main() {
  try {
    await mongoose.connect(MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    console.log('✅ Conectado a MongoDB');

    const categoriasCreadas = {};

    // 1. Crear categorías padre y subcategorías
    for (const catData of CATEGORIAS) {
      let categoriaPadre = await Category.findOne({ slug: catData.slug });
      if (!categoriaPadre) {
        categoriaPadre = await Category.create({
          name: catData.name,
          slug: catData.slug,
          description: catData.description || '',
          order: catData.order,
          isActive: true,
          showInMenu: true,
        });
        console.log(`✅ Categoría creada: ${categoriaPadre.name}`);
      } else {
        console.log(`⚠️  Categoría ya existe: ${categoriaPadre.name}`);
      }
      categoriasCreadas[catData.name] = categoriaPadre;

      // Crear subcategorías
      for (const sub of catData.subcategorias) {
        let subcategoria = await Category.findOne({ slug: sub.slug, parent: categoriaPadre._id });
        if (!subcategoria) {
          subcategoria = await Category.create({
            name: sub.name,
            slug: sub.slug,
            parent: categoriaPadre._id,
            description: sub.description || '',
            order: sub.order,
            isActive: true,
            showInMenu: true,
          });
          console.log(`   ✅ Subcategoría creada: ${subcategoria.name}`);
        } else {
          console.log(`   ⚠️  Subcategoría ya existe: ${subcategoria.name}`);
        }
        categoriasCreadas[sub.name] = subcategoria;
      }
    }

    // 2. Obtener todos los productos
    const productos = await Product.find({}).lean();
    console.log(`\n📦 Total productos encontrados: ${productos.length}`);

    let actualizados = 0;
    let errores = 0;

    // 3. Asignar cada producto a su categoría
    for (const producto of productos) {
      const { categoria: nombreCategoria, subcategoria: nombreSubcategoria } = clasificarProducto(
        producto.name || '',
        producto.shortDescription || '',
        producto.sku || ''
      );

      const categoriaObj = categoriasCreadas[nombreCategoria];
      if (!categoriaObj) {
        console.error(`❌ No se encontró categoría: ${nombreCategoria}`);
        errores++;
        continue;
      }

      let categoriaFinalId;

      if (nombreSubcategoria) {
        const subCatObj = categoriasCreadas[nombreSubcategoria];
        if (subCatObj) {
          categoriaFinalId = subCatObj._id;
        } else {
          categoriaFinalId = categoriaObj._id;
        }
      } else {
        categoriaFinalId = categoriaObj._id;
      }

      // Solo actualizar si la categoría cambió
      if (String(producto.category) !== String(categoriaFinalId)) {
        await Product.findByIdAndUpdate(producto._id, { category: categoriaFinalId });
        console.log(`   ✅ "${producto.name}" → ${nombreCategoria}${nombreSubcategoria ? ' > ' + nombreSubcategoria : ''}`);
        actualizados++;
      } else {
        console.log(`   ⏭️  "${producto.name}" ya tiene categoría correcta`);
      }
    }

    console.log(`\n✅ Resumen: ${actualizados} productos actualizados, ${errores} errores`);
  } catch (err) {
    console.error('❌ Error:', err.message);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 Desconectado de MongoDB');
  }
}

main();