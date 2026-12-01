const env = require('../config/env');
const AppError = require('../utils/AppError');
const cleanHtml = require('../utils/sanitizeHtml');

function limit(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength).trim();
}

function plainText(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripUrlText(value) {
  return String(value || '')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/gi, '$1')
    .replace(/(?:https?:\/\/|www\.)[^\s<]+/gi, '')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function cleanAiHtml(value) {
  return stripUrlText(
    cleanHtml(value)
      .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1')
      .replace(/<a\b[^>]*\/>/gi, '')
      .replace(/<p>\s*(?:&nbsp;)?\s*<\/p>/gi, '')
  );
}

function stringArray(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => limit(item, maxLength)).filter(Boolean))].slice(0, maxItems);
}

function usableImageUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (['localhost', '127.0.0.1', '0.0.0.0'].includes(url.hostname)) return null;
    return url.toString();
  } catch (error) {
    return null;
  }
}

function parseJsonResponse(raw) {
  const text = String(raw || '').trim();
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch (innerError) {
        // Se informa abajo con un error controlado.
      }
    }
    throw new AppError(
      'La IA devolvió un formato inválido. Probá generar nuevamente.',
      502,
      'AI_INVALID_RESPONSE'
    );
  }
}

function buildMessages({ kind, title, prompt, imageUrl }) {
  const isPost = kind === 'post';
  const system = [
    'Sos redactor/a de contenidos y SEO para Poroto Petshop, un petshop de Buenos Aires, Argentina.',
    'Escribís en español rioplatense neutro, claro, cálido y profesional.',
    'No inventes precios, promociones, direcciones, teléfonos ni datos comerciales que no se te den.',
    'Devolvés únicamente JSON válido, sin markdown, sin bloques de código y sin explicaciones.',
    isPost
      ? 'El JSON debe tener exactamente estas claves: title, excerpt, content, categories, tags, readingMinutes, metaTitle, metaDescription.'
      : 'El JSON debe tener exactamente estas claves: title, excerpt, content, metaTitle, metaDescription.',
    'content debe ser HTML semántico sanitizable usando solo p, h2, h3, ul, ol, li, strong, em y blockquote.',
    'No incluyas enlaces, URLs, dominios, correos electrónicos ni etiquetas <a> en content.',
    'No incluyas html, head, body, style, script, h1 ni imágenes dentro de content.',
  ].join(' ');

  const instructions = [
    isPost
      ? 'Escribí un artículo de blog útil y original de entre 700 y 1100 palabras, con subtítulos, listas y una introducción y cierre claros.'
      : 'Escribí el contenido de una página institucional de entre 350 y 650 palabras, con una introducción y secciones bien organizadas.',
    isPost
      ? 'categories debe ser un array de 1 a 3 categorías breves. tags debe ser un array de 3 a 6 etiquetas breves. readingMinutes debe ser un número entero.'
      : '',
    'El excerpt debe resumir el contenido en 1 o 2 frases.',
    'metaTitle debe tener como máximo 70 caracteres y metaDescription como máximo 180 caracteres.',
    imageUrl
      ? 'La imagen adjunta es la portada. Usala como referencia de tema y tono; no la describas literalmente salvo que sea necesario.'
      : '',
    title ? `Título actual o tema principal: ${title}` : '',
    prompt ? `Instrucciones del usuario: ${prompt}` : '',
    'Si falta información, usá supuestos generales y evitá datos específicos inventados.',
  ]
    .filter(Boolean)
    .join('\n');

  const userContent = [{ type: 'text', text: instructions }];
  const image = usableImageUrl(imageUrl);
  if (image) {
    userContent.push({ type: 'image_url', image_url: { url: image, detail: 'low' } });
  }

  return [
    { role: 'system', content: system },
    { role: 'user', content: userContent },
  ];
}

async function generateContent({ kind = 'post', title = '', prompt = '', imageUrl = '' } = {}) {
  if (!env.OPENAI_API_KEY) {
    throw new AppError(
      'Falta configurar OPENAI_API_KEY en el archivo .env del servidor.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.OPENAI_TIMEOUT_MS);
  let response;

  try {
    response = await fetch(`${env.OPENAI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: buildMessages({ kind, title, prompt, imageUrl }),
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new AppError(
        'La generación con IA tardó demasiado. Probá nuevamente.',
        504,
        'AI_TIMEOUT'
      );
    }
    throw new AppError(
      'No pudimos conectar con OpenAI. Revisá la configuración e intentá de nuevo.',
      502,
      'AI_REQUEST_FAILED'
    );
  } finally {
    clearTimeout(timeout);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AppError(
      payload?.error?.message || 'OpenAI rechazó la solicitud.',
      502,
      'AI_REQUEST_FAILED'
    );
  }

  const message = payload?.choices?.[0]?.message;
  if (message?.refusal) {
    throw new AppError(
      'La IA no pudo generar este contenido. Probá con otras instrucciones.',
      422,
      'AI_REFUSED'
    );
  }

  const rawContent = Array.isArray(message?.content)
    ? message.content.map((part) => part?.text || '').join('')
    : message?.content;
  const parsed = parseJsonResponse(rawContent);
  const content = cleanAiHtml(parsed.content);
  if (!content) {
    throw new AppError(
      'La IA no devolvió contenido utilizable. Probá generar nuevamente.',
      502,
      'AI_INVALID_RESPONSE'
    );
  }

  const isPost = kind === 'post';
  const resolvedTitle = limit(parsed.title || title, isPost ? 200 : 180);
  if (!resolvedTitle) {
    throw new AppError(
      'La IA no devolvió un título. Escribí un tema o título antes de generar.',
      502,
      'AI_INVALID_RESPONSE'
    );
  }

  const text = plainText(content);
  const estimateMinutes = Math.max(1, Math.ceil(text.split(/\s+/).filter(Boolean).length / 200));
  const readingMinutes = Number(parsed.readingMinutes);
  const excerpt = stripUrlText(limit(parsed.excerpt || text, isPost ? 400 : 300));

  return {
    kind: isPost ? 'post' : 'page',
    title: resolvedTitle,
    excerpt,
    content,
    categories: isPost ? stringArray(parsed.categories, 3, 80) : [],
    tags: isPost ? stringArray(parsed.tags, 6, 80) : [],
    readingMinutes:
      Number.isFinite(readingMinutes) && readingMinutes > 0
        ? Math.min(60, Math.round(readingMinutes))
        : estimateMinutes,
    seo: {
      metaTitle: stripUrlText(limit(parsed.metaTitle || resolvedTitle, 70)),
      metaDescription: stripUrlText(limit(parsed.metaDescription || excerpt, 180)),
      canonical: '',
      noindex: false,
    },
  };
}

function extractResponseText(payload) {
  const chunks = [];

  for (const output of payload?.output || []) {
    if (output.type !== 'message') continue;
    for (const part of output.content || []) {
      if (part.type === 'output_text' && part.text) chunks.push(part.text);
    }
  }

  return chunks.join('\n').trim();
}

function extractResponseSources(payload) {
  const sources = new Map();

  for (const output of payload?.output || []) {
    for (const part of output.content || []) {
      for (const annotation of part.annotations || []) {
        if (annotation.type !== 'url_citation' || !annotation.url) continue;

        try {
          const url = new URL(annotation.url);
          url.searchParams.delete('utm_source');
          sources.set(url.toString(), {
            title: limit(annotation.title || url.toString(), 160),
            url: url.toString(),
          });
        } catch (error) {
          // Ignoramos citas con URL inválida.
        }
      }
    }
  }

  return [...sources.values()].slice(0, 6);
}

function productContext(data = {}) {
  const lines = [
    `Nombre del producto: ${limit(data.name, 180)}`,
    data.sku ? `SKU: ${limit(data.sku, 60)}` : '',
    data.brandName ? `Marca: ${limit(data.brandName, 120)}` : '',
    data.categoryName ? `Categoría: ${limit(data.categoryName, 120)}` : '',
    data.tags?.length ? `Etiquetas: ${data.tags.map((tag) => limit(tag, 80)).filter(Boolean).join(', ')}` : '',
    data.species && data.species !== 'otros' ? `Especie: ${data.species}` : '',
    data.stage && data.stage !== 'todas' ? `Etapa de vida: ${data.stage}` : '',
    data.breedSize && data.breedSize !== 'todas' ? `Tamaño de raza: ${data.breedSize}` : '',
    data.type === 'bulk' ? 'Tipo de venta: fraccionado por kilo' : 'Tipo de venta: por unidad',
    data.weightKg ? `Peso o presentación: ${data.weightKg} kg` : '',
    data.currentShortDescription
      ? `Descripción corta actual: ${limit(data.currentShortDescription, 300)}`
      : '',
    data.currentDescription ? `Descripción actual: ${limit(data.currentDescription, 4000)}` : '',
    data.prompt ? `Instrucciones del usuario: ${limit(data.prompt, 1000)}` : '',
  ];

  return lines.filter(Boolean).join('\n');
}

function buildProductInstructions(data = {}, webEnabled = true) {
  const system = [
    'Sos redactor/a de e-commerce y SEO para Poroto Petshop, un petshop de Buenos Aires, Argentina.',
    'Escribís en español rioplatense neutro, claro, cálido y profesional.',
    'No inventes precios, stock, promociones, composiciones, porcentajes, indicaciones veterinarias ni datos que no puedas respaldar.',
    'No prometas curas ni resultados médicos. Usá lenguaje comercial prudente.',
    'Devolvés únicamente JSON válido, sin markdown, sin bloques de código y sin explicaciones.',
    'El JSON debe tener exactamente estas claves: shortDescription, description, metaTitle, metaDescription.',
    'shortDescription debe ser texto plano de hasta 300 caracteres.',
    'description debe ser HTML semántico sanitizable usando solo p, h2, h3, ul, ol, li, strong y em. No incluyas h1, imágenes, precios, stock, enlaces, URLs, dominios, correos electrónicos ni etiquetas <a>.',
    'metaTitle debe tener como máximo 70 caracteres y metaDescription como máximo 180 caracteres.',
  ].join(' ');

  const instructions = [
    webEnabled
      ? 'Antes de responder, buscá información real en internet sobre este producto usando el nombre, la marca y el SKU. Priorizá la web oficial de la marca, fabricantes y tiendas reconocidas.'
      : 'No tenés acceso a internet en esta ejecución. Usá únicamente los datos del producto y evitá inventar características específicas.',
    webEnabled
      ? 'Si encontrás información confiable, usala para describir características y beneficios reales. Si no encontrás datos suficientes, escribí una descripción comercial prudente usando solo los datos dados.'
      : '',
    'Escribí una descripción útil para la ficha del producto, con una introducción, características principales y beneficios. Podés usar listas si aportan claridad.',
    'No repitas literalmente la descripción actual; mejoralá y completala sin contradecirla.',
    'No menciones que la información fue buscada en internet ni cites fuentes dentro del texto.',
    productContext(data),
  ]
    .filter(Boolean)
    .join('\n');

  return { system, instructions };
}

async function requestProductWebSearch(data) {
  const { system, instructions } = buildProductInstructions(data, true);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.OPENAI_TIMEOUT_MS);
  let response;

  try {
    response = await fetch(`${env.OPENAI_BASE_URL.replace(/\/$/, '')}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        tools: [{ type: 'web_search' }],
        instructions: system,
        input: instructions,
        max_output_tokens: 2400,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new AppError(
        'La búsqueda y generación con IA tardó demasiado. Probá nuevamente.',
        504,
        'AI_TIMEOUT'
      );
    }
    throw new AppError(
      'No pudimos conectar con OpenAI. Revisá la configuración e intentá de nuevo.',
      502,
      'AI_REQUEST_FAILED'
    );
  } finally {
    clearTimeout(timeout);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AppError(
      payload?.error?.message || 'OpenAI rechazó la búsqueda.',
      502,
      'AI_REQUEST_FAILED'
    );
  }

  return {
    raw: extractResponseText(payload),
    sources: extractResponseSources(payload),
    searched: true,
  };
}

async function requestProductChat(data) {
  const { system, instructions } = buildProductInstructions(data, false);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.OPENAI_TIMEOUT_MS);
  let response;

  try {
    response = await fetch(`${env.OPENAI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.6,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: instructions },
        ],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new AppError(
        'La generación con IA tardó demasiado. Probá nuevamente.',
        504,
        'AI_TIMEOUT'
      );
    }
    throw new AppError(
      'No pudimos conectar con OpenAI. Revisá la configuración e intentá de nuevo.',
      502,
      'AI_REQUEST_FAILED'
    );
  } finally {
    clearTimeout(timeout);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AppError(
      payload?.error?.message || 'OpenAI rechazó la solicitud.',
      502,
      'AI_REQUEST_FAILED'
    );
  }

  const message = payload?.choices?.[0]?.message;
  if (message?.refusal) {
    throw new AppError(
      'La IA no pudo generar esta ficha. Probá con otras instrucciones.',
      422,
      'AI_REFUSED'
    );
  }

  return {
    raw: Array.isArray(message?.content)
      ? message.content.map((part) => part?.text || '').join('')
      : message?.content,
    sources: [],
    searched: false,
  };
}

async function generateProductContent(data = {}) {
  if (!env.OPENAI_API_KEY) {
    throw new AppError(
      'Falta configurar OPENAI_API_KEY en el archivo .env del servidor.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  const name = limit(data.name, 180);
  if (!name) {
    throw new AppError(
      'Escribí el nombre del producto antes de generar.',
      422,
      'PRODUCT_NAME_REQUIRED'
    );
  }

  let result;

  try {
    result = await requestProductWebSearch({ ...data, name });
  } catch (webSearchError) {
    result = null;
  }

  if (!result?.raw) {
    result = await requestProductChat({ ...data, name });
  }

  let parsed;

  try {
    parsed = parseJsonResponse(result.raw);
  } catch (parseError) {
    if (!result.searched) throw parseError;
    result = await requestProductChat({ ...data, name });
    parsed = parseJsonResponse(result.raw);
  }

  const description = cleanAiHtml(parsed.description).replace(/<img\b[^>]*>/gi, '');
  const text = plainText(description);

  if (!text) {
    throw new AppError(
      'La IA no devolvió una descripción utilizable. Probá generar nuevamente.',
      502,
      'AI_INVALID_RESPONSE'
    );
  }

  const shortDescription = stripUrlText(
    limit(parsed.shortDescription || plainText(parsed.excerpt) || text, 300)
  );
  const metaTitle = stripUrlText(limit(parsed.metaTitle || name, 70));
  const metaDescription = stripUrlText(limit(parsed.metaDescription || shortDescription || text, 180));

  return {
    shortDescription,
    description,
    seo: {
      metaTitle,
      metaDescription,
    },
    sources: result.sources,
    searched: result.searched,
    model: env.OPENAI_MODEL,
  };
}

async function generateSubscriptionSeo(data = {}) {
  if (!env.OPENAI_API_KEY) {
    throw new AppError(
      'Falta configurar OPENAI_API_KEY en el archivo .env del servidor.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  const name = limit(data.name, 120);
  if (!name) {
    throw new AppError(
      'Escribí el nombre del plan antes de generar el SEO.',
      422,
      'SUBSCRIPTION_NAME_REQUIRED'
    );
  }

  const includedItems = stringArray(data.includedItems, 20, 160);
  const benefits = stringArray(data.benefits, 12, 160);
  const frequencies = Array.isArray(data.frequencies)
    ? data.frequencies.map(Number).filter((value) => value > 0).slice(0, 12)
    : [];

  const system = [
    'Sos redactor/a de e-commerce y SEO para Poroto Petshop, un petshop de Buenos Aires, Argentina.',
    'Escribís en español rioplatense neutro, claro, cálido y profesional.',
    'No inventes precios, promociones, stock, datos veterinarios ni características que no se te den.',
    'No prometas curas ni resultados médicos. El servicio es de cuidado y nutrición, no veterinario.',
    'Devolvés únicamente JSON válido, sin markdown, sin bloques de código y sin explicaciones.',
    'El JSON debe tener exactamente estas claves: metaTitle, metaDescription, description.',
    'metaTitle debe tener como máximo 70 caracteres y metaDescription como máximo 180 caracteres.',
    'No incluyas el nombre del comercio al final del metaTitle: el sitio lo agrega automáticamente.',
    'description debe ser texto plano de 1 o 2 frases, sin HTML, sin precios inventados y con un tono comercial prudente.',
  ].join(' ');

  const instructions = [
    'Escribí el SEO de un plan de suscripción recurrente de alimentos y cuidado para mascotas.',
    `Nombre del plan: ${name}.`,
    data.description ? `Descripción actual: ${limit(data.description, 1500)}.` : '',
    includedItems.length ? `Ítems incluidos: ${includedItems.join('; ')}.` : '',
    benefits.length ? `Beneficios: ${benefits.join('; ')}.` : '',
    frequencies.length
      ? `Frecuencias disponibles: cada ${frequencies.join(', ')} semanas.`
      : '',
    Number(data.price) > 0
      ? 'El plan tiene un precio fijo cargado. No repitas el monto en el SEO salvo que sea necesario.'
      : 'El plan se cotiza según los productos; no inventes un precio.',
    'Incluí de forma natural palabras objetivo cuando correspondan: "suscripción alimento mascotas", "alimento balanceado a domicilio" y "arena para gatos a domicilio".',
    'Evitá keywords repetidas en exceso y no uses mayúsculas sostenidas.',
    data.prompt ? `Instrucciones del usuario: ${limit(data.prompt, 1000)}` : '',
    'Si falta información, usá supuestos generales y no inventes datos específicos.',
  ]
    .filter(Boolean)
    .join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.OPENAI_TIMEOUT_MS);
  let response;

  try {
    response = await fetch(`${env.OPENAI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.6,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: instructions },
        ],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new AppError(
        'La generación con IA tardó demasiado. Probá nuevamente.',
        504,
        'AI_TIMEOUT'
      );
    }
    throw new AppError(
      'No pudimos conectar con OpenAI. Revisá la configuración e intentá de nuevo.',
      502,
      'AI_REQUEST_FAILED'
    );
  } finally {
    clearTimeout(timeout);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AppError(
      payload?.error?.message || 'OpenAI rechazó la solicitud.',
      502,
      'AI_REQUEST_FAILED'
    );
  }

  const message = payload?.choices?.[0]?.message;
  if (message?.refusal) {
    throw new AppError(
      'La IA no pudo generar el SEO de este plan. Probá con otras instrucciones.',
      422,
      'AI_REFUSED'
    );
  }

  const raw = Array.isArray(message?.content)
    ? message.content.map((part) => part?.text || '').join('')
    : message?.content;
  const parsed = parseJsonResponse(raw);

  const metaTitle = stripUrlText(
    limit(
      plainText(parsed.metaTitle || name).replace(/\s*[|\-–]\s*Poroto Petshop\s*$/i, ''),
      70
    )
  );
  const metaDescription = stripUrlText(
    limit(plainText(parsed.metaDescription || parsed.description || ''), 180)
  );

  if (!metaTitle || !metaDescription) {
    throw new AppError(
      'La IA no devolvió un SEO utilizable. Probá generar nuevamente.',
      502,
      'AI_INVALID_RESPONSE'
    );
  }

  return {
    seo: { metaTitle, metaDescription },
    description: stripUrlText(limit(plainText(parsed.description || ''), 2000)),
    model: env.OPENAI_MODEL,
  };
}

module.exports = { generateContent, generateProductContent, generateSubscriptionSeo };
