import { Hono } from "hono";
import { handle } from "hono/cloudflare-pages";
import { seedProducts } from "../data/seed-products.js";

const app = new Hono().basePath("/api");
const productPrefix = "product:";
const productOrderKey = "settings:product-order";
const productsInitializedKey = "settings:products-initialized";
const cloudinaryFolder = "wellness-shop/products";
const allowedImageHost = "res.cloudinary.com";
const orderedSeedProducts = seedProducts.map((product, sortOrder) => ({
  ...product,
  id: `seed-${product.id}`,
  status: "active",
  sortOrder
}));

function isAdminPasswordValid(provided, expected) {
  if (typeof provided !== "string" || !expected) {
    return false;
  }
  const providedBytes = new TextEncoder().encode(provided);
  const expectedBytes = new TextEncoder().encode(expected);
  if (providedBytes.length !== expectedBytes.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < providedBytes.length; index += 1) {
    difference |= providedBytes[index] ^ expectedBytes[index];
  }
  return difference === 0;
}

function requireKv(c) {
  if (!c.env.PRODUCTS) {
    return c.json({ error: "Cloudflare KV binding PRODUCTS is not configured." }, 503);
  }
  return null;
}

function requireAdmin(c) {
  if (!c.env.ADMIN_PASSWORD) {
    return c.json({ error: "ADMIN_PASSWORD is not configured." }, 503);
  }
  if (!isAdminPasswordValid(c.req.header("x-admin-password"), c.env.ADMIN_PASSWORD)) {
    return c.json({ error: "The admin password is incorrect." }, 401);
  }
  return null;
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidPrice(value) {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);
}

function isCloudinaryImageUrl(value, cloudName) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.hostname === allowedImageHost
      && url.pathname.startsWith(`/${cloudName}/image/upload/`);
  } catch {
    return false;
  }
}

async function listProductKeys(kv) {
  const keys = [];
  let cursor;
  let complete = false;
  while (!complete) {
    const page = await kv.list({
      prefix: productPrefix,
      limit: 1000,
      ...(cursor ? { cursor } : {})
    });
    keys.push(...page.keys);
    complete = page.list_complete;
    cursor = page.cursor;
  }
  return keys;
}

async function listProducts(kv) {
  const keys = await listProductKeys(kv);
  if (keys.length === 0) {
    if (await kv.get(productsInitializedKey)) {
      return [];
    }
    await Promise.all(
      orderedSeedProducts.map((product) => kv.put(`${productPrefix}${product.id}`, JSON.stringify(product)))
    );
    await kv.put(productsInitializedKey, "true");
    return orderedSeedProducts;
  }
  await kv.put(productsInitializedKey, "true");
  const products = await Promise.all(keys.map(({ name }) => kv.get(name, "json")));
  const savedProducts = products.filter(Boolean);
  const seedProductsById = new Map(orderedSeedProducts.map((product) => [product.id, product]));
  await Promise.all(savedProducts.map(async (product) => {
    const seedProduct = seedProductsById.get(product.id);
    if (seedProduct && product.tag === product.id.slice("seed-".length)) {
      product.tag = seedProduct.tag;
      await kv.put(`${productPrefix}${product.id}`, JSON.stringify(product));
    }
  }));
  if (await kv.get(productOrderKey) === "manual") {
    return savedProducts.sort(
      (left, right) => (left.sortOrder ?? Number.MAX_SAFE_INTEGER) - (right.sortOrder ?? Number.MAX_SAFE_INTEGER)
        || left.name.localeCompare(right.name)
    );
  }
  return savedProducts.sort((left, right) => {
    if (left.createdAt && right.createdAt) {
      return right.createdAt.localeCompare(left.createdAt)
        || (left.sortOrder ?? Number.MAX_SAFE_INTEGER) - (right.sortOrder ?? Number.MAX_SAFE_INTEGER);
    }
    if (left.createdAt) return -1;
    if (right.createdAt) return 1;
    return (left.sortOrder ?? Number.MAX_SAFE_INTEGER) - (right.sortOrder ?? Number.MAX_SAFE_INTEGER)
      || left.name.localeCompare(right.name);
  });
}

async function cloudinarySignature(timestamp, apiSecret) {
  const params = new URLSearchParams({
    folder: cloudinaryFolder,
    timestamp: String(timestamp)
  });
  const signatureBase = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const bytes = new TextEncoder().encode(`${signatureBase}${apiSecret.trim()}`);
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

app.get("/health", (c) => c.json({ status: "ok" }));

app.get("/products", async (c) => {
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;
  const products = await listProducts(c.env.PRODUCTS);
  return c.json(products.filter((product) => (product.status ?? "active") === "active"));
});

app.get("/admin/products", async (c) => {
  const authError = requireAdmin(c);
  if (authError) return authError;
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;
  return c.json(await listProducts(c.env.PRODUCTS));
});

app.get("/products/:id", async (c) => {
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;
  const products = await listProducts(c.env.PRODUCTS);
  const product = products.find(
    (item) => item.id === c.req.param("id") && (item.status ?? "active") === "active"
  );
  if (!product) {
    return c.json({ error: "Product not found." }, 404);
  }
  return c.json(product);
});

app.post("/admin/session", async (c) => {
  if (!c.env.ADMIN_PASSWORD) {
    return c.json({ error: "ADMIN_PASSWORD is not configured." }, 503);
  }
  const body = await c.req.json().catch(() => null);
  if (!isAdminPasswordValid(body?.password, c.env.ADMIN_PASSWORD)) {
    return c.json({ error: "The admin password is incorrect." }, 401);
  }
  return c.json({ status: "ok" });
});

app.post("/admin/cloudinary-signature", async (c) => {
  const authError = requireAdmin(c);
  if (authError) return authError;
  if (!c.env.CLOUDINARY_CLOUD_NAME || !c.env.CLOUDINARY_API_KEY || !c.env.CLOUDINARY_API_SECRET) {
    return c.json({ error: "Cloudinary credentials are not configured." }, 503);
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await cloudinarySignature(timestamp, c.env.CLOUDINARY_API_SECRET);
  return c.json({
    apiKey: c.env.CLOUDINARY_API_KEY.trim(),
    cloudName: c.env.CLOUDINARY_CLOUD_NAME.trim(),
    folder: cloudinaryFolder,
    timestamp,
    signature
  });
});

app.post("/products", async (c) => {
  const authError = requireAdmin(c);
  if (authError) return authError;
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;

  const body = await c.req.json().catch(() => null);
  const {
    name,
    category,
    brand = "",
    quantity = "",
    description,
    longDescription = "",
    highlights = [],
    currency = "EUR",
    price = null,
    oldPrice = null,
    isOnSale = false,
    isBestSeller = false,
    rating = null,
    reviewCount = null,
    trustNote = "",
    promoCode = "",
    affiliateLink,
    images,
    tag = "",
    status = "active"
  } = body || {};
  const validImages = Array.isArray(images)
    && images.length <= 6
    && images.every((image) => typeof image === "string"
      && isCloudinaryImageUrl(image, c.env.CLOUDINARY_CLOUD_NAME));
  if (
    typeof name !== "string" || !name.trim() || name.trim().length > 120
    || typeof category !== "string" || !category.trim() || category.trim().length > 60
    || typeof brand !== "string" || brand.trim().length > 120
    || typeof quantity !== "string" || quantity.trim().length > 120
    || typeof tag !== "string" || tag.trim().length > 120
    || typeof description !== "string" || !description.trim() || description.trim().length > 2000
    || typeof longDescription !== "string" || longDescription.trim().length > 5000
    || !Array.isArray(highlights) || highlights.length > 3
    || highlights.some((item) => typeof item !== "string" || !item.trim() || item.trim().length > 200)
    || !["EUR", "USD"].includes(currency)
    || !isValidPrice(price) || !isValidPrice(oldPrice)
    || typeof isOnSale !== "boolean" || typeof isBestSeller !== "boolean"
    || (rating !== null && (typeof rating !== "number" || rating < 0 || rating > 5))
    || (reviewCount !== null && (!Number.isInteger(reviewCount) || reviewCount < 0))
    || typeof trustNote !== "string" || trustNote.trim().length > 180
    || typeof promoCode !== "string" || promoCode.trim().length > 60
    || typeof affiliateLink !== "string" || !isHttpUrl(affiliateLink.trim())
    || !["active", "inactive"].includes(status)
    || !validImages
  ) {
    return c.json({
      error: "Provide a name, category, description, valid HTTP(S) affiliate link, and up to six Cloudinary images."
    }, 400);
  }

  const products = await listProducts(c.env.PRODUCTS);
  const manualOrder = await c.env.PRODUCTS.get(productOrderKey) === "manual";
  const product = {
    id: crypto.randomUUID(),
    name: name.trim(),
    category: category.trim(),
    brand: brand.trim(),
    tag: tag.trim(),
    quantity: quantity.trim(),
    description: description.trim(),
    longDescription: longDescription.trim(),
    highlights: highlights.map((item) => item.trim()),
    currency,
    price,
    oldPrice,
    isOnSale,
    isBestSeller,
    rating,
    reviewCount,
    trustNote: trustNote.trim(),
    promoCode: promoCode.trim(),
    affiliateLink: affiliateLink.trim(),
    images,
    status,
    createdAt: new Date().toISOString(),
    ...(manualOrder ? { sortOrder: 0 } : {})
  };
  if (manualOrder) {
    await Promise.all(products.map((item, index) => {
      item.sortOrder = index + 1;
      return c.env.PRODUCTS.put(`${productPrefix}${item.id}`, JSON.stringify(item));
    }));
  }
  await c.env.PRODUCTS.put(`${productPrefix}${product.id}`, JSON.stringify(product));
  return c.json(product, 201);
});

app.post("/products/import", async (c) => {
  const authError = requireAdmin(c);
  if (authError) return authError;
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;

  const body = await c.req.json().catch(() => null);
  const productsToImport = Array.isArray(body) ? body : body?.products;
  if (!Array.isArray(productsToImport) || productsToImport.length === 0 || productsToImport.length > 500) {
    return c.json({ error: "Upload a JSON array containing between 1 and 500 products." }, 400);
  }

  const products = await listProducts(c.env.PRODUCTS);
  const existingIds = new Set(products.map((product) => product.id));
  const importedIds = new Set();
  const skipped = [];
  const imported = [];
  const manualOrder = await c.env.PRODUCTS.get(productOrderKey) === "manual";
  const nextSortOrder = products.reduce(
    (maximum, product) => Math.max(maximum, product.sortOrder ?? -1),
    -1
  ) + 1;

  for (const [index, item] of productsToImport.entries()) {
    const id = typeof item?.id === "string"
      ? item.id.trim()
      : Number.isSafeInteger(item?.id) && item.id > 0
        ? String(item.id)
        : "";
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(id)) {
      skipped.push({ index: index + 1, id: id || "(missing)", reason: "Provide a unique ID using letters, numbers, dots, underscores, or hyphens." });
      continue;
    }
    if (existingIds.has(id) || importedIds.has(id)) {
      skipped.push({ index: index + 1, id, reason: "This ID already exists. Change the ID to import it as a new product." });
      continue;
    }

    const {
      name,
      category,
      brand = "",
      tag = "",
      quantity = "",
      description,
      longDescription = "",
      highlights = [],
      currency = "EUR",
      price = null,
      oldPrice = null,
      isOnSale = false,
      isBestSeller = false,
      rating = null,
      reviewCount = null,
      trustNote = "",
      promoCode = "",
      affiliateLink,
      images = [],
      status = "active"
    } = item;
    const validImages = Array.isArray(images)
      && images.length <= 6
      && images.every((image) => typeof image === "string"
        && isCloudinaryImageUrl(image, c.env.CLOUDINARY_CLOUD_NAME));
    const invalidFields = [];
    if (typeof name !== "string" || !name.trim() || name.trim().length > 120) invalidFields.push("name");
    if (typeof category !== "string" || !category.trim() || category.trim().length > 60) invalidFields.push("category");
    if (typeof brand !== "string" || brand.trim().length > 120) invalidFields.push("brand");
    if (typeof tag !== "string" || tag.trim().length > 120) invalidFields.push("tag");
    if (typeof quantity !== "string" || quantity.trim().length > 120) invalidFields.push("quantity");
    if (typeof description !== "string" || !description.trim() || description.trim().length > 2000) invalidFields.push("description");
    if (typeof longDescription !== "string" || longDescription.trim().length > 5000) invalidFields.push("longDescription");
    if (!Array.isArray(highlights) || highlights.length > 3 || highlights.some(
      (highlight) => typeof highlight !== "string" || !highlight.trim() || highlight.trim().length > 200
    )) invalidFields.push("highlights");
    if (!["EUR", "USD"].includes(currency)) invalidFields.push("currency");
    if (!isValidPrice(price)) invalidFields.push("price");
    if (!isValidPrice(oldPrice)) invalidFields.push("oldPrice");
    if (typeof isOnSale !== "boolean") invalidFields.push("isOnSale");
    if (typeof isBestSeller !== "boolean") invalidFields.push("isBestSeller");
    if (rating !== null && (typeof rating !== "number" || rating < 0 || rating > 5)) invalidFields.push("rating");
    if (reviewCount !== null && (!Number.isInteger(reviewCount) || reviewCount < 0)) invalidFields.push("reviewCount");
    if (typeof trustNote !== "string" || trustNote.trim().length > 180) invalidFields.push("trustNote");
    if (typeof promoCode !== "string" || promoCode.trim().length > 60) invalidFields.push("promoCode");
    if (typeof affiliateLink !== "string" || !isHttpUrl(affiliateLink.trim())) invalidFields.push("affiliateLink");
    if (!["active", "inactive"].includes(status)) invalidFields.push("status");
    if (!validImages) invalidFields.push("images");
    if (invalidFields.length) {
      skipped.push({ index: index + 1, id, reason: `Invalid or missing fields: ${invalidFields.join(", ")}.` });
      continue;
    }

    const product = {
      id,
      name: name.trim(),
      category: category.trim(),
      brand: brand.trim(),
      tag: tag.trim(),
      quantity: quantity.trim(),
      description: description.trim(),
      longDescription: longDescription.trim(),
      highlights: highlights.map((highlight) => highlight.trim()),
      currency,
      price,
      oldPrice,
      isOnSale,
      isBestSeller,
      rating,
      reviewCount,
      trustNote: trustNote.trim(),
      promoCode: promoCode.trim(),
      affiliateLink: affiliateLink.trim(),
      images,
      status,
      createdAt: new Date().toISOString(),
      sortOrder: manualOrder ? imported.length : nextSortOrder + imported.length
    };
    imported.push(product);
    importedIds.add(id);
  }

  if (manualOrder && imported.length) {
    await Promise.all(products.map((product, index) => {
      product.sortOrder = index + imported.length;
      return c.env.PRODUCTS.put(`${productPrefix}${product.id}`, JSON.stringify(product));
    }));
  }
  await Promise.all(imported.map((product) =>
    c.env.PRODUCTS.put(`${productPrefix}${product.id}`, JSON.stringify(product))
  ));
  return c.json({ imported: imported.length, skipped, products: imported });
});

app.put("/products/order", async (c) => {
  const authError = requireAdmin(c);
  if (authError) return authError;
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;

  const body = await c.req.json().catch(() => null);
  const { ids } = body || {};
  const products = await listProducts(c.env.PRODUCTS);
  if (
    !Array.isArray(ids)
    || ids.length !== products.length
    || ids.some((id) => typeof id !== "string")
    || new Set(ids).size !== products.length
    || products.some((product) => !ids.includes(product.id))
  ) {
    return c.json({ error: "Provide every product ID exactly once to save the order." }, 400);
  }

  const productsById = new Map(products.map((product) => [product.id, product]));
  await Promise.all(ids.map((id, sortOrder) => {
    const product = productsById.get(id);
    product.sortOrder = sortOrder;
    return c.env.PRODUCTS.put(`${productPrefix}${id}`, JSON.stringify(product));
  }));
  await c.env.PRODUCTS.put(productOrderKey, "manual");
  return c.json({ status: "ok" });
});

app.put("/products/:id", async (c) => {
  const authError = requireAdmin(c);
  if (authError) return authError;
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;

  const id = c.req.param("id");
  const existing = await c.env.PRODUCTS.get(`${productPrefix}${id}`, "json");
  if (!existing) {
    return c.json({ error: "Product not found." }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const {
    name,
    category,
    brand = "",
    quantity = "",
    description,
    longDescription = "",
    highlights = [],
    currency = existing.currency || "EUR",
    price = existing.price ?? null,
    oldPrice = existing.oldPrice ?? null,
    isOnSale = existing.isOnSale ?? false,
    isBestSeller = existing.isBestSeller ?? false,
    rating = null,
    reviewCount = null,
    trustNote = "",
    promoCode = "",
    affiliateLink,
    images,
    tag = "",
    status = existing.status || "active"
  } = body || {};
  const validImages = Array.isArray(images)
    && images.length <= 6
    && images.every((image) => typeof image === "string"
      && isCloudinaryImageUrl(image, c.env.CLOUDINARY_CLOUD_NAME));
  if (
    typeof name !== "string" || !name.trim() || name.trim().length > 120
    || typeof category !== "string" || !category.trim() || category.trim().length > 60
    || typeof brand !== "string" || brand.trim().length > 120
    || typeof quantity !== "string" || quantity.trim().length > 120
    || typeof tag !== "string" || tag.trim().length > 120
    || typeof description !== "string" || !description.trim() || description.trim().length > 2000
    || typeof longDescription !== "string" || longDescription.trim().length > 5000
    || !Array.isArray(highlights) || highlights.length > 3
    || highlights.some((item) => typeof item !== "string" || !item.trim() || item.trim().length > 200)
    || !["EUR", "USD"].includes(currency)
    || !isValidPrice(price) || !isValidPrice(oldPrice)
    || typeof isOnSale !== "boolean" || typeof isBestSeller !== "boolean"
    || (rating !== null && (typeof rating !== "number" || rating < 0 || rating > 5))
    || (reviewCount !== null && (!Number.isInteger(reviewCount) || reviewCount < 0))
    || typeof trustNote !== "string" || trustNote.trim().length > 180
    || typeof promoCode !== "string" || promoCode.trim().length > 60
    || typeof affiliateLink !== "string" || !isHttpUrl(affiliateLink.trim())
    || !["active", "inactive"].includes(status)
    || !validImages
  ) {
    return c.json({
      error: "Provide a name, category, quantity, description, valid HTTP(S) affiliate link, and up to six Cloudinary images."
    }, 400);
  }

  const product = {
    ...existing,
    name: name.trim(),
    category: category.trim(),
    brand: brand.trim(),
    tag: tag.trim(),
    quantity: quantity.trim(),
    description: description.trim(),
    longDescription: longDescription.trim(),
    highlights: highlights.map((item) => item.trim()),
    currency,
    price,
    oldPrice,
    isOnSale,
    isBestSeller,
    rating,
    reviewCount,
    trustNote: trustNote.trim(),
    promoCode: promoCode.trim(),
    affiliateLink: affiliateLink.trim(),
    images,
    status
  };
  await c.env.PRODUCTS.put(`${productPrefix}${id}`, JSON.stringify(product));
  return c.json(product);
});

app.delete("/products/:id", async (c) => {
  const authError = requireAdmin(c);
  if (authError) return authError;
  const bindingError = requireKv(c);
  if (bindingError) return bindingError;

  const id = c.req.param("id");
  const existing = await c.env.PRODUCTS.get(`${productPrefix}${id}`);
  if (!existing) {
    return c.json({ error: "Product not found." }, 404);
  }
  await c.env.PRODUCTS.delete(`${productPrefix}${id}`);

  if (await c.env.PRODUCTS.get(productOrderKey) === "manual") {
    const remaining = await listProducts(c.env.PRODUCTS);
    await Promise.all(remaining.map((product, sortOrder) => {
      product.sortOrder = sortOrder;
      return c.env.PRODUCTS.put(`${productPrefix}${product.id}`, JSON.stringify(product));
    }));
  }
  return c.json({ status: "ok" });
});

app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "The request could not be completed." }, 500);
});

export const onRequest = handle(app);
