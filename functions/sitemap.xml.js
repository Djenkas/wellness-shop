import { seedProducts } from "./data/seed-products.js";

const productPrefix = "product:";
const productsInitializedKey = "settings:products-initialized";

function escapeXml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function getActiveProducts(kv) {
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

  if (keys.length === 0 && !(await kv.get(productsInitializedKey))) {
    return seedProducts
      .filter((product) => (product.status ?? "active") === "active")
      .map((product) => ({ ...product, id: `seed-${product.id}` }));
  }

  const products = await Promise.all(keys.map(({ name }) => kv.get(name, "json")));
  return products.filter((product) => product && (product.status ?? "active") === "active");
}

export async function onRequestGet({ request, env }) {
  if (!env.PRODUCTS) {
    return new Response("Product catalog is unavailable.", { status: 503 });
  }

  const origin = new URL(request.url).origin;
  const products = await getActiveProducts(env.PRODUCTS);
  const urls = [
    `${origin}/`,
    `${origin}/about-contact`,
    `${origin}/privacy-terms-disclosure`,
    ...products.map((product) => `${origin}/products/${encodeURIComponent(product.id)}`)
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`
    + urls.map((url) => `<url><loc>${escapeXml(url)}</loc></url>`).join("")
    + `</urlset>`;

  return new Response(sitemap, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300"
    }
  });
}
