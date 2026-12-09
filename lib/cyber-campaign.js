export const CYBER_LOGO_URL = "https://assets.cybermonday.com.ar/assets/2026/imgs/icons/cybermonday.svg";
export const promotionTypes = {
  cyberMonday: { name: "CyberMonday", logoUrl: CYBER_LOGO_URL, tag: "cyberMonday" },
  blackFriday: { name: "Black Friday", logoUrl: "", tag: "blackFriday" },
  custom: { name: "Promoción Nativa", logoUrl: "", tag: null },
};

export function safePromotionLogo(value) {
  if (typeof value !== "string" || value.length > 2048) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function isPromotionProduct(campaign, product) {
  const active = typeof product.estadoTienda === "string" ? product.estadoTienda === "Activo" : product.active === true;
  const tag = promotionTypes[campaign.type || "cyberMonday"]?.tag;
  return active && (!tag || product[tag] === true);
}

export const defaultCyberCampaign = {
  id: "cybermonday-2026",
  type: "cyberMonday",
  name: "CyberMonday",
  logoUrl: CYBER_LOGO_URL,
  enabled: false,
  startsAt: "",
  endsAt: "",
  extended: false,
  title: "Tu próximo proyecto empieza hoy.",
  description: "Renová tus espacios con nuestra selección CyberMonday.",
  buttonText: "Explorar ofertas",
  terms: "Ofertas en productos seleccionados. Consultá stock y condiciones de compra.",
  selectionMode: "automatic",
  productIds: [],
  maxProducts: 3,
  popupEnabled: true,
  popupDelaySeconds: 6,
  popupCooldownHours: 24,
};

export function normalizeCyberCampaign(raw = {}) {
  const type = Object.hasOwn(promotionTypes, raw.type) ? raw.type : "cyberMonday";
  const text = (key, max) => String(raw[key] ?? defaultCyberCampaign[key]).trim().slice(0, max);
  const date = (value) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : "";
  const bounded = (value, fallback, min, max) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Math.trunc(Number(value)))) : fallback;
  return {
    id: text("id", 80).replace(/[^a-zA-Z0-9_-]/g, "") || defaultCyberCampaign.id,
    type,
    name: String(raw.name ?? promotionTypes[type].name).trim().slice(0, 60),
    logoUrl: raw.logoUrl === undefined ? promotionTypes[type].logoUrl : safePromotionLogo(raw.logoUrl),
    enabled: raw.enabled === true,
    startsAt: date(raw.startsAt),
    endsAt: date(raw.endsAt),
    extended: raw.extended === true,
    title: text("title", 100),
    description: text("description", 240),
    buttonText: text("buttonText", 40),
    terms: text("terms", 500),
    selectionMode: type === "custom" || raw.selectionMode === "manual" ? "manual" : "automatic",
    productIds: Array.isArray(raw.productIds) ? [...new Set(raw.productIds.filter((id) => typeof id === "string" && id.length > 0 && id.length <= 150 && !id.includes("/") && id !== "." && id !== ".."))].slice(0, 24) : [],
    maxProducts: bounded(raw.maxProducts, 3, 1, 3),
    popupEnabled: raw.popupEnabled !== false,
    popupDelaySeconds: bounded(raw.popupDelaySeconds, 6, 3, 60),
    popupCooldownHours: bounded(raw.popupCooldownHours, 24, 1, 168),
  };
}

// Only an explicit new-campaign action changes this internal identifier.
// Normal edits, extensions, failed saves and reloads preserve the existing ID.
export function createCyberCampaignDraft(current) {
  return {
    ...normalizeCyberCampaign(current),
    id: `promo-${globalThis.crypto.randomUUID()}`,
    enabled: false,
    startsAt: "",
    endsAt: "",
    extended: false,
  };
}

export function validateCyberCampaign(campaign) {
  if (!campaign.enabled) return null;
  if (!campaign.name?.trim()) return "Completá el nombre de la promoción.";
  if (!campaign.startsAt || !campaign.endsAt || Date.parse(campaign.endsAt) <= Date.parse(campaign.startsAt)) {
    return "Configurá un inicio y un cierre válidos; el cierre debe ser posterior al inicio.";
  }
  if (Date.parse(campaign.endsAt) <= Date.now()) return "El cierre de una promoción activa debe estar en el futuro.";
  if (!campaign.title || !campaign.buttonText) return "Completá el título y el texto del botón.";
  if (campaign.selectionMode === "manual" && !campaign.productIds.length) return "Seleccioná al menos un producto o usá la selección automática.";
  return null;
}

export const defaultPromotion = defaultCyberCampaign;
export const normalizePromotion = normalizeCyberCampaign;
export const validatePromotion = validateCyberCampaign;
export const createPromotionDraft = createCyberCampaignDraft;
