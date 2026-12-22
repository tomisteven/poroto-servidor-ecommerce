const ROLES = Object.freeze({
  ADMIN: 'admin',
  EDITOR: 'editor',
  OPERATOR: 'operador',
  CUSTOMER: 'customer',
});

const STAFF_ROLES = Object.freeze([ROLES.ADMIN, ROLES.EDITOR, ROLES.OPERATOR]);

const PRODUCT_TYPES = Object.freeze({
  UNIT: 'unit',
  BULK: 'bulk',
});

const PRODUCT_STATUS = Object.freeze(['activo', 'borrador', 'archivado']);

const SPECIES = Object.freeze(['perro', 'gato', 'otros']);
const STAGES = Object.freeze(['cachorro', 'adulto', 'senior', 'todas']);
const BREED_SIZES = Object.freeze(['pequeno', 'mediano', 'grande', 'todas']);

const ORDER_STATUS = Object.freeze([
  'pendiente_pago',
  'pagado',
  'en_preparacion',
  'listo_retirar',
  'enviado',
  'entregado',
  'cancelado',
  'reembolsado',
]);

const PAYMENT_METHODS = Object.freeze(['mercadopago', 'transferencia', 'efectivo', 'whatsapp']);
const PAYMENT_STATUS = Object.freeze(['pendiente', 'aprobado', 'rechazado', 'reembolsado']);
const DELIVERY_METHODS = Object.freeze(['pickup', 'delivery']);

const BANNER_POSITIONS = Object.freeze([
  'hero',
  'announcement',
  'category',
  'listing',
  'cart',
  'popup',
]);

const POPUP_TEMPLATES = Object.freeze(['club', 'split', 'postal', 'flyer', 'ticket']);

const HOME_SECTION_TYPES = Object.freeze([
  'hero',
  'benefits',
  'howToBuy',
  'subscriptionSpotlight',
  'featuredCategories',
  'featuredProducts',
  'offers',
  'newProducts',
  'subscriptionPlans',
  'brands',
  'midBanner',
  'textImage',
  'kineticText',
  'marquee',
  'testimonials',
  'faqs',
  'map',
  'newsletter',
]);

const CONTENT_STATUS = Object.freeze(['borrador', 'publicado']);

const SUBSCRIPTION_PLAN_TYPES = Object.freeze([
  'esencial',
  'completo_gato',
  'completo_perro',
  'multi_mascota',
  'personalizado',
  'piedras',
  'piedras_comida',
  'completo_accesorios',
]);

const SUBSCRIPTION_LEVELS = Object.freeze(['basico', 'premium', 'completo']);
const SUBSCRIPTION_COMPONENT_CADENCES = Object.freeze([
  'every_delivery',
  'monthly',
  'bimonthly',
  'once',
]);
const SUBSCRIPTION_PRICE_MODES = Object.freeze(['fixed', 'catalog']);

const SUBSCRIPTION_STATUS = Object.freeze([
  'pending',
  'active',
  'paused',
  'past_due',
  'cancelled',
]);

const SUBSCRIPTION_FREQUENCIES = Object.freeze([1, 2, 4, 6, 8]);
const SUBSCRIPTION_ITEM_MODALITIES = Object.freeze(['unit', 'kilo', 'amount']);
const SUBSCRIPTION_PAYMENT_METHODS = Object.freeze([
  'mp_preapproval',
  'payment_link',
  'transferencia',
]);

const SUBSCRIPTION_DELIVERY_STATUS = Object.freeze([
  'scheduled',
  'paid',
  'preparing',
  'out_for_delivery',
  'delivered',
  'failed',
  'skipped',
]);

const SUBSCRIPTION_PAYMENT_STATUS = Object.freeze([
  'pending',
  'paid',
  'failed',
  'refunded',
]);

const SUBSCRIPTION_EVENT_TYPES = Object.freeze([
  'subscription.created',
  'subscription.paused',
  'subscription.resumed',
  'subscription.cancelled',
  'subscription.skipped',
  'subscription.updated',
  'payment.upcoming',
  'payment.approved',
  'payment.failed',
  'payment.recovered',
  'payment.retry',
  'delivery.scheduled',
  'delivery.out_for_delivery',
  'delivery.delivered',
  'delivery.stock_issue',
  'price.changed',
  'pet.birthday',
]);

module.exports = {
  ROLES,
  STAFF_ROLES,
  PRODUCT_TYPES,
  PRODUCT_STATUS,
  SPECIES,
  STAGES,
  BREED_SIZES,
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  DELIVERY_METHODS,
  BANNER_POSITIONS,
  POPUP_TEMPLATES,
  HOME_SECTION_TYPES,
  CONTENT_STATUS,
  SUBSCRIPTION_PLAN_TYPES,
  SUBSCRIPTION_LEVELS,
  SUBSCRIPTION_COMPONENT_CADENCES,
  SUBSCRIPTION_PRICE_MODES,
  SUBSCRIPTION_STATUS,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_ITEM_MODALITIES,
  SUBSCRIPTION_PAYMENT_METHODS,
  SUBSCRIPTION_DELIVERY_STATUS,
  SUBSCRIPTION_PAYMENT_STATUS,
  SUBSCRIPTION_EVENT_TYPES,
};
