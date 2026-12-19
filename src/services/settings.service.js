const SiteSettings = require('../models/SiteSettings');
const ThemeSettings = require('../models/ThemeSettings');
const { isMercadoPagoConfigured, hasMercadoPagoBricks } = require('./payment.service');

async function getPublicSettings() {
  const [site, theme] = await Promise.all([
    SiteSettings.findOne({ key: 'site' }).lean(),
    ThemeSettings.findOne({ key: 'theme' }).lean(),
  ]);

  // Sólo se expone lo que el storefront necesita; las plantillas de email,
  // drafts y metadatos internos quedan fuera del endpoint público.
  const publicBusiness = site?.business ? { ...site.business } : site?.business;
  if (publicBusiness) delete publicBusiness.orderNotificationEmail;

  const publicSite = site
    ? {
        business: publicBusiness,
        shipping: site.shipping,
        payments: {
          ...site.payments,
          mercadopagoAvailable: isMercadoPagoConfigured(),
          mercadopagoBricksAvailable: hasMercadoPagoBricks(),
        },
        checkout: site.checkout || { mode: 'online', whatsappMessage: '' },
        bulk: site.bulk,
        seo: site.seo,
        maintenance: site.maintenance,
        whatsapp: site.whatsapp,
        globalTexts: site.globalTexts,
        announcements: site.announcements || [],
      }
    : null;

  const publicTheme = theme
    ? {
        colors: theme.colors,
        fonts: theme.fonts,
        radius: theme.radius,
        buttons: theme.buttons,
        cards: theme.cards,
        animations: theme.animations,
        logoLight: theme.logoLight,
        logoDark: theme.logoDark,
        favicon: theme.favicon,
        ogImage: theme.ogImage,
        logoHeight: theme.logoHeight,
      }
    : null;

  return {
    site: publicSite,
    theme: publicTheme,
  };
}

module.exports = { getPublicSettings };
