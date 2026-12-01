const slugify = require('slugify');

function toSlug(value) {
  return slugify(String(value || ''), {
    lower: true,
    strict: true,
    locale: 'es',
    trim: true,
  });
}

async function uniqueSlug(Model, value, excludeId) {
  const base = toSlug(value) || 'item';
  let slug = base;
  let counter = 2;

  for (;;) {
    const filter = { slug };
    if (excludeId) filter._id = { $ne: excludeId };

    const exists = await Model.exists(filter);
    if (!exists) return slug;

    slug = `${base}-${counter}`;
    counter += 1;
  }
}

module.exports = { toSlug, uniqueSlug };
