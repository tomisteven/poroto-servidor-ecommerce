const { z } = require('zod');

// Límites alineados con los modelos (Product y Category) para que un lote del
// POS no pueda guardar textos gigantes ni URLs con esquemas inseguros.
const posProductSchema = z.object({
  sku: z.string().trim().min(1, 'SKU es requerido').max(80, 'SKU demasiado largo'),
  nombre: z.string().trim().min(1, 'Nombre es requerido').max(160, 'Nombre demasiado largo'),
  descripcion: z.string().max(5000, 'Descripción demasiado larga').optional().default(''),
  stock: z.number().nonnegative().optional().default(0),
  precioVenta: z.number().positive('Precio de venta debe ser mayor a 0'),
  precioCosto: z.number().nonnegative().optional(),
  activo: z.boolean().optional().default(true),
  mostrarEnCatalogo: z.boolean().optional().default(true),
  imagen: z
    .union([
      z.literal(''),
      z
        .string()
        .url('La URL de la imagen no es válida')
        .refine((value) => /^https?:\/\//i.test(value), 'La imagen debe usar http o https'),
    ])
    .optional(),
  categoria: z.string().trim().max(120, 'Categoría demasiado larga').optional().default(''),
});

const posBatchSchema = z.object({
  products: z
    .array(posProductSchema)
    .min(1, 'El lote no puede estar vacío')
    .max(500, 'El lote admite hasta 500 productos por vez'),
});

module.exports = { posProductSchema, posBatchSchema };
