const z = require('zod');

const posProductSchema = z.object({
  sku: z.string().min(1, 'SKU es requerido'),
  nombre: z.string().min(1, 'Nombre es requerido'),
  descripcion: z.string().optional(),
  stock: z.number().nonnegative().optional().default(0),
  precioVenta: z.number().positive('Precio de venta debe ser mayor a 0'),
  precioCosto: z.number().nonnegative().optional(),
  activo: z.boolean().default(true),
  mostrarEnCatalogo: z.boolean().default(true),
  imagen: z.string().url().optional(),
  categoria: z.string().optional(),
});

module.exports = { posProductSchema };
