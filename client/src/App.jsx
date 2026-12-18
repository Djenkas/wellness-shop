import { useEffect, useMemo, useRef, useState } from "react";
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams
} from "react-router-dom";

const adminPasswordKey = "wellness-shop-admin-password";
const siteName = "Wellness Boosted";
const defaultSiteDescription = "Thoughtful wellness products and practical recommendations to help you boost your well-being.";
const priceFormatters = {
  EUR: new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }),
  USD: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
};
const categoryOrder = [
  "Powdered Meals",
  "Hot Meals",
  "Drinks & Snacks",
  "Greens & Superfoods",
  "Ready-to-drink Meals",
  "Merch"
];

async function getProducts() {
  const response = await fetch("/api/products");
  if (!response.ok) {
    throw new Error("Products could not be loaded.");
  }
  return response.json();
}

async function getAdminProducts(password) {
  const response = await fetch("/api/admin/products", {
    headers: { "x-admin-password": password }
  });
  if (!response.ok) {
    throw new Error("Products could not be loaded.");
  }
  return response.json();
}

function getProductHighlights(product) {
  if (Array.isArray(product.highlights) && product.highlights.length > 0) {
    return product.highlights;
  }
  return product.description?.trim() ? [product.description.trim()] : [];
}

function formatPrice(price, currency = "EUR") {
  return typeof price === "number" ? priceFormatters[currency].format(price) : "";
}

function PageMetadata({ title, description, structuredData, noIndex = false }) {
  const schema = structuredData
    ? JSON.stringify(structuredData).replace(/</g, "\\u003c")
    : "";

  useEffect(() => {
    document.title = title;

    let descriptionMeta = document.querySelector('meta[name="description"]');
    if (!descriptionMeta) {
      descriptionMeta = document.createElement("meta");
      descriptionMeta.name = "description";
      document.head.append(descriptionMeta);
    }
    descriptionMeta.content = description;

    const robotsMeta = document.querySelector('meta[name="robots"]');
    if (noIndex) {
      const meta = robotsMeta || document.head.appendChild(document.createElement("meta"));
      meta.name = "robots";
      meta.content = "noindex, nofollow";
    } else if (robotsMeta) {
      robotsMeta.remove();
    }

    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.append(canonical);
    }
    canonical.href = `${window.location.origin}${window.location.pathname}`;

    const schemaScript = schema ? document.createElement("script") : null;
    if (schemaScript) {
      schemaScript.type = "application/ld+json";
      schemaScript.textContent = schema;
      document.head.append(schemaScript);
    }
    return () => schemaScript?.remove();
  }, [description, noIndex, schema, title]);

  return null;
}

async function uploadProductImages(files, password, onAuthExpired) {
  if (!files.length) return [];
  const signatureResponse = await fetch("/api/admin/cloudinary-signature", {
    method: "POST",
    headers: { "x-admin-password": password }
  });
  const signature = await signatureResponse.json();
  if (!signatureResponse.ok) {
    if (signatureResponse.status === 401) onAuthExpired();
    throw new Error(signature.error || "Cloudinary upload could not be authorized.");
  }

  return Promise.all(files.map(async (file) => {
    const uploadData = new FormData();
    uploadData.set("file", file);
    uploadData.set("api_key", signature.apiKey);
    uploadData.set("timestamp", String(signature.timestamp));
    uploadData.set("folder", signature.folder);
    uploadData.set("signature", signature.signature);
    const uploadResponse = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/image/upload`,
      { method: "POST", body: uploadData }
    );
    const uploadResult = await uploadResponse.json();
    if (!uploadResponse.ok || !uploadResult.secure_url) {
      throw new Error(uploadResult.error?.message || "A product image could not be uploaded.");
    }
    return uploadResult.secure_url;
  }));
}

function Header() {
  return (
    <header className="topbar">
      <Link className="brand" to="/">
        <span className="brand-name">
          <span className="brand-word">Well<span>ness</span></span>{" "}
          <span className="brand-word">Boosted</span>
        </span>
        <span className="brand-domain">wellboosted.com</span>
      </Link>
      <nav aria-label="Main navigation">
        <Link to="/">Catalog</Link>
      </nav>
    </header>
  );
}

function ProductTile({ product }) {
  const hasImage = Boolean(product.images?.[0]);
  return (
    <Link className="product-card-preview" to={`/products/${product.id}`}>
      <span className="preview-image-stage">
        {(product.isOnSale || product.isBestSeller) && (
          <span className="product-badges">
            {product.isOnSale && <span className="product-badge sale-badge">Sale</span>}
            {product.isBestSeller && <span className="product-badge bestseller-badge">Best seller</span>}
          </span>
        )}
        {hasImage ? (
          <img src={product.images[0]} alt={`${product.name} product`} />
        ) : (
          <span className="preview-art" aria-hidden="true">
            <span className="preview-cube" />
          </span>
        )}
        <span className="preview-action" aria-hidden="true">View product details <span>↗</span></span>
      </span>
      <span className="preview-copy">
        <span className="preview-category">{product.category}</span>
        <span className="preview-title">{product.name}</span>
        {product.quantity && <span className="preview-quantity">{product.quantity}</span>}
        {(product.price != null || product.oldPrice != null) && (
          <span className="preview-prices">
            {product.price != null && <span>{formatPrice(product.price, product.currency)}</span>}
            {product.oldPrice != null && <del>{formatPrice(product.oldPrice, product.currency)}</del>}
          </span>
        )}
      </span>
    </Link>
  );
}

function RecommendationAssistant() {
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [isEnabled, setIsEnabled] = useState(null);
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "Hi there! 👋 What are you looking for today? I can help you find the perfect supplements for your wellness goals."
    }
  ]);
  const messageListRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetch("/api/assistant/status")
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "The wellness guide status could not be loaded.");
        }
        if (active) setIsEnabled(result.enabled === true);
      })
      .catch((error) => {
        console.error("The wellness guide status could not be loaded.", error);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isOpen && messageListRef.current) {
      messageListRef.current.scrollTop = messageListRef.current.scrollHeight;
    }
  }, [isOpen, messages]);

  async function sendMessage(event) {
    event.preventDefault();
    const text = message.trim();
    if (!text || isSending) return;

    setMessage("");
    setIsSending(true);
    setMessages((currentMessages) => [...currentMessages, { role: "user", text }]);
    try {
      const history = messages
        .filter((item) => item.role === "user" || item.role === "assistant")
        .slice(-8)
        .map(({ role, text: messageText }) => ({ role, text: messageText }));
      const response = await fetch("/api/recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, history })
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || "Recommendations are temporarily unavailable. Please try again.");
      }
      setMessages((currentMessages) => [
        ...currentMessages,
        { role: "assistant", text: result.reply, products: result.products }
      ]);
    } catch (error) {
      setMessages((currentMessages) => [
        ...currentMessages,
        {
          role: "assistant",
          text: error.message || "Could not reach the recommendation service. Please try again."
        }
      ]);
    } finally {
      setIsSending(false);
    }
  }

  if (!isEnabled || location.pathname.startsWith("/admin")) return null;

  return (
    <aside className="recommendation-assistant" aria-label="Supplement suggestion assistant">
      {isOpen && (
        <section className="assistant-panel" aria-label="Supplement recommendations">
          <div className="assistant-header">
            <div className="assistant-identity">
              <span className="assistant-mascot" aria-hidden="true">
                <span className="assistant-mascot-leaf" />
                <span className="assistant-mascot-eye assistant-mascot-eye-left"><i /></span>
                <span className="assistant-mascot-eye assistant-mascot-eye-right"><i /></span>
              </span>
              <span className="assistant-title">
                <strong>Wellness guide</strong>
                <span>Hi! How can I help you today?</span>
              </span>
            </div>
            <button
              aria-label="Close wellness guide"
              className="assistant-close"
              onClick={() => setIsOpen(false)}
              type="button"
            >
              ×
            </button>
          </div>
          <div className="assistant-messages" ref={messageListRef} aria-live="polite">
            {messages.map((item, index) => (
              <div className={`assistant-message ${item.role}`} key={`${index}-${item.role}`}>
                <p>{item.text}</p>
                {item.products?.map((product) => (
                  <article className="assistant-product" key={product.id}>
                    {product.image && <img src={product.image} alt="" loading="lazy" />}
                    <div>
                      <span>{product.category}</span>
                      {(product.isOnSale || product.isNew) && (
                        <span className="assistant-product-badges">
                          {product.isOnSale && <span className="assistant-product-badge sale">On sale</span>}
                          {product.isNew && <span className="assistant-product-badge new">New</span>}
                        </span>
                      )}
                      <Link to={`/products/${encodeURIComponent(product.id)}`}>{product.name}</Link>
                      {product.affiliateLink && (
                        <a href={product.affiliateLink} rel="sponsored noreferrer" target="_blank">
                          Check today&apos;s deal <span aria-hidden="true">→</span>
                        </a>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            ))}
            {isSending && <p className="assistant-thinking" role="status">Finding a match…</p>}
          </div>
          <form className="assistant-form" onSubmit={sendMessage}>
            <label className="assistant-sr-only" htmlFor="assistant-message">Your general wellness goal</label>
            <input
              autoComplete="off"
              id="assistant-message"
              maxLength={1000}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="What are you looking for?"
              value={message}
            />
            <button disabled={isSending || !message.trim()} type="submit">Ask</button>
          </form>
          <p className="assistant-disclaimer">
            General shopping information only, not medical advice. Ask a healthcare professional about health conditions, medications, or pregnancy.
          </p>
        </section>
      )}
      <button
        aria-expanded={isOpen}
        aria-label={isOpen ? "Close wellness guide" : "Get supplement suggestions"}
        className="assistant-toggle"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        {isOpen ? "Close" : "Need help choosing?"}
      </button>
    </aside>
  );
}

function ShopPage() {
  const [products, setProducts] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("All items");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getProducts()
      .then(setProducts)
      .catch((loadError) => setError(loadError.message))
      .finally(() => setLoading(false));
  }, []);

  const categories = useMemo(
    () => {
      const available = new Set(products.map((product) => product.category));
      const preferred = categoryOrder.filter((category) => available.delete(category));
      return ["All items", ...preferred, ...[...available].sort()];
    },
    [products]
  );
  const visibleProducts = selectedCategory === "All items"
    ? products
    : products.filter((product) => product.category === selectedCategory);

  return (
    <>
      <PageMetadata title="Boost Your Wellness | Wellness Boosted" description={defaultSiteDescription} />
      <section className="intro">
        <h1>Daily nutrition<em> built</em> for results</h1>
      </section>

      <section className="shop-layout" aria-label="Shop products">
        <aside className="category-sidebar">
          <p className="sidebar-title">Browse by goal</p>
          <div className="category-list" aria-label="Product categories">
            {categories.map((category) => (
              <button
                className={`category-pill${selectedCategory === category ? " selected" : ""}`}
                aria-pressed={selectedCategory === category}
                key={category}
                onClick={() => setSelectedCategory(category)}
                type="button"
              >
                <span>{category}</span>
                <span className="pill-arrow" aria-hidden="true">→</span>
              </button>
            ))}
          </div>
        </aside>

        <div className="products-area">
          <div className="products-heading">
            <h2>{selectedCategory === "All items" ? "Everyday favorites" : selectedCategory}</h2>
            <span>{visibleProducts.length} {visibleProducts.length === 1 ? "item" : "items"}</span>
          </div>
          {error ? (
            <p className="message" role="alert">{error} Make sure the server is running.</p>
          ) : loading ? (
            <p className="message">Loading products…</p>
          ) : visibleProducts.length ? (
            <div className="product-grid">
              {visibleProducts.map((product) => <ProductTile key={product.id} product={product} />)}
            </div>
          ) : (
            <p className="message">No products in this category yet.</p>
          )}
        </div>
      </section>
    </>
  );
}

function ProductPage() {
  const { id } = useParams();
  const [product, setProduct] = useState(null);
  const [relatedProducts, setRelatedProducts] = useState([]);
  const [relatedError, setRelatedError] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/products/${encodeURIComponent(id)}`)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Product not found." : "Product could not be loaded.");
        }
        return response.json();
      })
      .then((loadedProduct) => {
        if (!active) return;
        setProduct(loadedProduct);
        getProducts()
          .then((items) => {
            if (!active) return;
            const candidates = items.filter((item) => item.id !== loadedProduct.id);
            const sameCategory = candidates.filter((item) => item.category === loadedProduct.category);
            const otherProducts = candidates.filter((item) => item.category !== loadedProduct.category);
            setRelatedProducts([...sameCategory, ...otherProducts].slice(0, 2));
          })
          .catch(() => {
            if (active) setRelatedError("More products could not be loaded.");
          });
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (error) {
    return <p className="page-message" role="alert">{error} <Link to="/">Back to main</Link></p>;
  }
  if (!product) {
    return <p className="page-message">Loading product…</p>;
  }

  const retailerName = product.affiliateLink?.toLowerCase().includes("iherb.com") ? "iHerb" : "retailer";
  const highlights = getProductHighlights(product);
  const productUrl = `${window.location.origin}/products/${encodeURIComponent(product.id)}`;
  const productSchema = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.longDescription || product.description,
    category: product.category,
    url: productUrl,
    ...(product.brand ? { brand: { "@type": "Brand", name: product.brand } } : {}),
    ...(product.images?.length ? { image: product.images } : {}),
    ...(typeof product.price === "number" ? {
      offers: {
        "@type": "Offer",
        price: product.price,
        priceCurrency: product.currency || "EUR",
        url: product.affiliateLink || productUrl
      }
    } : {})
  };
  return (
    <>
      <PageMetadata
        title={`${product.name} | ${siteName}`}
        description={product.description || defaultSiteDescription}
        structuredData={productSchema}
      />
      <section className="detail-layout">
        <div className="detail-media">
          <div className="detail-gallery">
            {product.images?.length ? (
              product.images.map((image, index) => (
                <a
                  className="detail-image-link"
                  href={product.affiliateLink}
                  key={`${image}-${index}`}
                  rel="sponsored noreferrer"
                  target="_blank"
                  aria-label={`View ${product.name} at ${retailerName}`}
                >
                  <img src={image} alt={`${product.name} ${index + 1}`} />
                </a>
              ))
            ) : (
              <div className="detail-art" aria-hidden="true">
                <span className="detail-cube" />
              </div>
            )}
          </div>
          <section className="detail-long-description" aria-labelledby="product-description-heading">
            <h2 id="product-description-heading">About {product.name}</h2>
            <p>{product.longDescription?.trim() || product.description}</p>
          </section>
        </div>
        <div className="detail-copy">
          <p className="eyebrow">{product.category}</p>
          <h1>
            {product.affiliateLink ? (
              <a className="product-title-link" href={product.affiliateLink} rel="sponsored noreferrer" target="_blank">
                {product.name}
              </a>
            ) : product.name}
          </h1>
          {(product.quantity || product.brand) && (
            <div className="detail-product-meta">
              {product.brand && <p className="detail-brand">{product.brand}</p>}
              {product.quantity && <p className="detail-quantity">{product.quantity}</p>}
            </div>
          )}
          {(product.isOnSale || product.isBestSeller) && (
            <div className="product-badges detail-badges">
              {product.isOnSale && <span className="product-badge sale-badge">Sale</span>}
              {product.isBestSeller && <span className="product-badge bestseller-badge">Best seller</span>}
            </div>
          )}
          {(product.price != null || product.oldPrice != null) && (
            <div className="detail-prices" aria-label="Product price">
              {product.price != null && <strong>{formatPrice(product.price, product.currency)}</strong>}
              {product.oldPrice != null && <del>{formatPrice(product.oldPrice, product.currency)}</del>}
            </div>
          )}
          {(product.rating != null || product.reviewCount > 0 || product.trustNote) && (
            <div className="product-trust">
              {product.rating != null && (
                <span className="product-rating">
                  <span aria-label={`${product.rating} out of 5 stars`}>{"★".repeat(Math.round(product.rating))}</span>
                  {product.rating.toFixed(1)}
                </span>
              )}
              {product.reviewCount > 0 && <span>{product.reviewCount.toLocaleString()} {retailerName} reviews</span>}
              {product.trustNote && <span>{product.trustNote}</span>}
            </div>
          )}
          {highlights.length > 0 && (
            <ul className="product-highlights">
              {highlights.map((highlight, index) => <li key={`${index}-${highlight}`}>{highlight}</li>)}
            </ul>
          )}
          {product.promoCode && (
            <div className="promo-code-box">
              <strong>New or returning {retailerName} shopper?</strong>
              <span>Use code <code>{product.promoCode}</code> at checkout for extra savings.</span>
            </div>
          )}
          {product.affiliateLink && (
            <a className="retailer-cta" href={product.affiliateLink} target="_blank" rel="sponsored noreferrer">
              Check today&apos;s deal at {retailerName} <span aria-hidden="true">→</span>
            </a>
          )}
          <Link className="browse-all-link" to="/">← Browse All Daily Supplements</Link>
        </div>
      </section>
      <section className="related-products" aria-labelledby="related-products-heading">
        <div className="related-products-heading">
          <p className="eyebrow">Keep exploring</p>
          <h2 id="related-products-heading">Browse our products</h2>
        </div>
        {relatedError ? (
          <p className="message" role="status">{relatedError}</p>
        ) : relatedProducts.length > 0 ? (
          <div className="product-grid">
            {relatedProducts.map((item) => <ProductTile key={item.id} product={item} />)}
          </div>
        ) : null}
      </section>
    </>
  );
}

function AboutContactPage() {
  const [contactStatus, setContactStatus] = useState("");
  const [contactError, setContactError] = useState("");
  const [isSendingContact, setIsSendingContact] = useState(false);

  async function sendContactMessage(event) {
    event.preventDefault();
    if (isSendingContact) return;
    setContactError("");
    setContactStatus("");
    setIsSendingContact(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.get("name"),
          email: formData.get("email"),
          message: formData.get("message"),
          website: formData.get("website")
        })
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || "Your message could not be sent. Please try again.");
      }
      form.reset();
      setContactStatus("Thanks! Your message has been sent.");
    } catch (error) {
      setContactError(error.message || "Your message could not be sent. Please try again.");
    } finally {
      setIsSendingContact(false);
    }
  }

  return (
    <>
    <PageMetadata
      title={`About & Contact | ${siteName}`}
      description="Learn about Wellness Boosted and contact us with questions about our wellness product guides."
    />
    <article className="legal-page">
      <Link className="back-link" to="/">← Back to main</Link>
      <p className="eyebrow">wellness</p>
      <h1>About &amp; Contact</h1>
      <p className="legal-updated">Last updated: December 2026</p>

      <section>
        <h2>About</h2>
        <p>
         We are independent creators of custom web solutions and digital services, and this website is our dedicated wellness curation project. We built this platform to help people choose daily supplements without the guesswork. By reviewing ingredient details, testing information, and real customer feedback, we do the heavy lifting before connecting you directly to third-party retailers for checkout and delivery.
        </p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>
          Have a question about a listed product or a general inquiry? <a href="#contact-form">Contact here</a>.
        </p>
        <p>
          For order tracking, shipping, payments, or returns, please contact the retailer directly using your
          order confirmation.
        </p>
      </section>
      <section id="contact-form" className="contact-form-section">
        <h2>Send us a message</h2>
        <form className="contact-form" onSubmit={sendContactMessage}>
          <label>
            Name
            <input autoComplete="name" maxLength="100" name="name" required />
          </label>
          <label>
            Email
            <input autoComplete="email" maxLength="254" name="email" required type="email" />
          </label>
          <label>
            Message
            <textarea maxLength="5000" name="message" required rows="6" />
          </label>
          <label className="contact-form-honeypot" aria-hidden="true">
            Website
            <input autoComplete="off" name="website" tabIndex="-1" />
          </label>
          {contactError && <p className="form-error" role="alert">{contactError}</p>}
          {contactStatus && <p className="form-success" role="status">{contactStatus}</p>}
          <button className="submit-button" disabled={isSendingContact} type="submit">
            {isSendingContact ? "Sending…" : "Send message"}
          </button>
        </form>
      </section>
    </article>
    </>
  );
}

function PrivacyTermsPage() {
  return (
    <>
    <PageMetadata
      title={`Privacy, Terms & Disclosure | ${siteName}`}
      description="Read the privacy policy, terms of use, medical disclaimer, and affiliate disclosure for Wellness Boosted."
    />
    <article className="legal-page">
      <Link className="back-link" to="/">← Back to main</Link>
      <p className="eyebrow">Site information</p>
      <h1>Privacy, Terms &amp; Disclosure</h1>
      <p className="legal-updated">Last updated: December 2026</p>

      <section>
        <h2>Affiliate Disclosure</h2>
        <p>
          Wellness Boosted is operated by an individual affiliate marketer. Some links on this website are affiliate
          links to third-party retailers. If you click one and make a purchase, we may earn a small commission
          at no extra cost to you and you may also receive discount or other benefits. Here you will find best sellers
          or products on sale from reputable retailers, but we do not guarantee that any product is the best or only option for your needs.
          We aim to feature products we have researched and believe may offer value. Thank you for your trust.
          Retailer discounts, prices, and availability may change.
        </p>
      </section>

      <section>
        <h2>Terms of Use &amp; Medical Disclaimer</h2>
        <h3>Not medical advice</h3>
        <p>
          Site content, product descriptions, and wellness categories are for general informational and
          educational purposes only. Nothing on this site is medical advice or a diagnosis or treatment.
          Consult a qualified healthcare professional before starting a dietary supplement, especially if you
          are pregnant, nursing, taking medication, or have a medical condition.
        </p>
        <h3>Third-party purchases</h3>
        <p>
          Wellness Boosted does not sell, store, or ship products. Transactions, payments, shipping, returns, and
          customer support are handled by the external retailer. Product prices, promotions, and availability
          can change on the retailer&apos;s website.
        </p>
      </section>

      <section>
        <h2>Privacy Policy</h2>
        <p>
          We do not collect payment details, home addresses, or sensitive personal records through this
          website. If you use the contact form, we use your name, email address, and message to respond to your
          inquiry. The message is delivered through Cloudflare Email Service; it is not stored by this website.
        </p>
        <h3>Wellness guide</h3>
        <p>
          If you use the wellness guide, your message is sent to Cloudflare Workers AI to find relevant
          products from our catalog. We do not save chat messages in this app. Please do not include
          sensitive personal or medical information.
        </p>
        <h3>Cookies &amp; analytics</h3>
        <p>
          If analytics or advertising tools are enabled, they may use cookies or similar technologies to
          measure site performance and campaigns, including page views and clicks to retailers. These tools
          may process usage information. You can manage or clear cookies through your browser settings.
        </p>
        <h3>Third-party links</h3>
        <p>
          Product links take you to external retailers, which have their own privacy policies and terms.
          Please review those policies before making a purchase.
        </p>
        <h3>Your privacy requests</h3>
        <p>
          To ask about personal information you have sent us or request its correction or deletion, use the
          {" "}<Link to="/about-contact#contact-form">contact form</Link>.
        </p>
      </section>
    </article>
    </>
  );
}

function AdminPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { productId } = useParams();
  const [password, setPassword] = useState(() => sessionStorage.getItem(adminPasswordKey) || "");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [error, setError] = useState("");
  const [products, setProducts] = useState([]);
  const [isLoadingProducts, setIsLoadingProducts] = useState(false);
  const [notice, setNotice] = useState("");
  const [assistantEnabled, setAssistantEnabled] = useState(null);
  const [isSavingAssistantSetting, setIsSavingAssistantSetting] = useState(false);
  const mode = productId
    ? "edit"
    : location.pathname === "/admin/products"
      ? "manage"
      : location.pathname === "/admin/import"
        ? "import"
        : location.pathname === "/admin/settings"
          ? "settings"
          : "add";

  async function authenticate(event) {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Admin access could not be verified.");
      }
      sessionStorage.setItem(adminPasswordKey, password);
      setIsAuthenticated(true);
    } catch (loginError) {
      setError(loginError.message);
    }
  }

  useEffect(() => {
    if (!password) return;
    let active = true;
    fetch("/api/admin/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password })
    }).then(async (response) => {
      if (!response.ok) throw new Error("The saved admin password is no longer valid.");
      if (active) setIsAuthenticated(true);
    }).catch((loginError) => {
      if (!active) return;
      sessionStorage.removeItem(adminPasswordKey);
      setPassword("");
      setError(loginError.message);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || mode === "add" || mode === "settings") return;
    let active = true;
    setIsLoadingProducts(true);
    getAdminProducts(password)
      .then((items) => {
        if (active) setProducts(items);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setIsLoadingProducts(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, mode, password]);

  useEffect(() => {
    if (!isAuthenticated || mode !== "settings") return;
    let active = true;
    setAssistantEnabled(null);
    setError("");
    fetch("/api/admin/settings/assistant", {
      headers: { "x-admin-password": password }
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) {
        handleUnauthorized(response);
        throw new Error(result.error || "Settings could not be loaded.");
      }
      if (active) setAssistantEnabled(result.enabled === true);
    }).catch((loadError) => {
      if (active) setError(loadError.message);
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, mode, password]);

  function handleUnauthorized(response) {
    if (response.status !== 401) return;
    sessionStorage.removeItem(adminPasswordKey);
    setIsAuthenticated(false);
  }

  async function reorderProducts(productIdToMove, targetIndex) {
    const previous = products;
    const reordered = [...products];
    const sourceIndex = reordered.findIndex((product) => product.id === productIdToMove);
    if (sourceIndex < 0 || sourceIndex === targetIndex || targetIndex < 0 || targetIndex >= reordered.length) return;
    const [moved] = reordered.splice(sourceIndex, 1);
    reordered.splice(targetIndex, 0, moved);
    setProducts(reordered);
    setError("");
    try {
      const response = await fetch("/api/products/order", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-admin-password": password
        },
        body: JSON.stringify({ ids: reordered.map((product) => product.id) })
      });
      const result = await response.json();
      if (!response.ok) {
        handleUnauthorized(response);
        throw new Error(result.error || "Product order could not be saved.");
      }
    } catch (saveError) {
      setProducts(previous);
      setError(saveError.message);
    }
  }

  async function deleteProduct(product) {
    if (!window.confirm(`Delete "${product.name}"? This cannot be undone. Its Cloudinary image files will remain.`)) return;
    setError("");
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}`, {
        method: "DELETE",
        headers: { "x-admin-password": password }
      });
      const result = await response.json();
      if (!response.ok) {
        handleUnauthorized(response);
        throw new Error(result.error || "Product could not be deleted.");
      }
      setProducts((current) => current.filter((item) => item.id !== product.id));
      setNotice("Product deleted.");
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  function handleProductSaved(message) {
    setNotice(message);
    setError("");
    if (mode === "edit") navigate("/admin/products");
  }

  function signOut() {
    sessionStorage.removeItem(adminPasswordKey);
    setPassword("");
    setIsAuthenticated(false);
  }

  async function saveAssistantSetting(enabled) {
    setError("");
    setNotice("");
    setIsSavingAssistantSetting(true);
    try {
      const response = await fetch("/api/admin/settings/assistant", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-admin-password": password
        },
        body: JSON.stringify({ enabled })
      });
      const result = await response.json();
      if (!response.ok) {
        handleUnauthorized(response);
        throw new Error(result.error || "The wellness guide setting could not be saved.");
      }
      setAssistantEnabled(result.enabled === true);
      setNotice(`Wellness guide ${result.enabled ? "enabled" : "disabled"}.`);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsSavingAssistantSetting(false);
    }
  }

  const editedProduct = productId ? products.find((product) => product.id === productId) : null;

  return (
    <>
    <PageMetadata title={`Admin | ${siteName}`} description="Manage Wellness Boosted products." noIndex />
    <section className="admin-page">
      <Link className="back-link" to="/">← Back to main</Link>
      <div className="admin-heading">
        <div>
          <p className="eyebrow">Store management</p>
          <h1>{isAuthenticated ? mode === "manage" ? "Manage products" : mode === "edit" ? "Edit product" : mode === "settings" ? "Settings" : "Add a product" : "Admin sign in"}</h1>
        </div>
        {isAuthenticated && <button className="text-button" onClick={signOut} type="button">Sign out</button>}
      </div>

      {!isAuthenticated ? (
        <form className="admin-form login-form" onSubmit={authenticate}>
          <label>
            Admin password
            <input
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="submit-button" type="submit">Continue</button>
        </form>
      ) : (
        <>
          <nav className="admin-tabs" aria-label="Store management">
            <Link className={mode === "add" ? "active" : ""} to="/admin">Add product</Link>
            <Link className={mode === "import" ? "active" : ""} to="/admin/import">Import JSON</Link>
            <Link className={mode === "manage" || mode === "edit" ? "active" : ""} to="/admin/products">Manage products</Link>
            <Link className={mode === "settings" ? "active" : ""} to="/admin/settings">Settings</Link>
          </nav>
          {notice && <p className="form-success" role="status">{notice}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          {mode === "manage" ? (
            <ProductManager
              loading={isLoadingProducts}
              onDelete={deleteProduct}
              onMove={reorderProducts}
              products={products}
            />
          ) : mode === "import" ? (
            <ProductImport
              onAuthExpired={() => {
                sessionStorage.removeItem(adminPasswordKey);
                setIsAuthenticated(false);
              }}
              onImported={(result) => {
                setNotice(`${result.imported} product${result.imported === 1 ? "" : "s"} imported.`);
                setProducts((current) => [...current, ...result.products]);
              }}
              password={password}
            />
          ) : mode === "settings" ? (
            <section className="admin-settings" aria-labelledby="assistant-setting-heading">
              <div>
                <h2 id="assistant-setting-heading">Wellness guide</h2>
                <p className="field-note">
                  Show or hide the supplement suggestion assistant on the storefront. When disabled, new recommendation requests are also blocked.
                </p>
              </div>
              {assistantEnabled === null ? (
                <p className="message" role="status">Loading settings…</p>
              ) : (
                <label className="setting-toggle">
                  <span>
                    <strong>{assistantEnabled ? "Enabled" : "Disabled"}</strong>
                    <span>{assistantEnabled ? "Visitors can ask for product suggestions." : "The assistant is hidden from visitors."}</span>
                  </span>
                  <input
                    checked={assistantEnabled}
                    disabled={isSavingAssistantSetting}
                    onChange={(event) => saveAssistantSetting(event.target.checked)}
                    type="checkbox"
                  />
                </label>
              )}
            </section>
          ) : mode === "edit" ? (
            isLoadingProducts ? (
              <p className="message">Loading product…</p>
            ) : editedProduct ? (
              <ProductForm
                key={editedProduct.id}
                onAuthExpired={() => {
                  sessionStorage.removeItem(adminPasswordKey);
                  setIsAuthenticated(false);
                }}
                onSaved={() => handleProductSaved("Product updated.")}
                password={password}
                product={editedProduct}
              />
            ) : (
              <p className="message">Product not found. <Link to="/admin/products">Back to products</Link></p>
            )
          ) : (
            <ProductForm
              key="new-product"
              onAuthExpired={() => {
                sessionStorage.removeItem(adminPasswordKey);
                setIsAuthenticated(false);
              }}
              onSaved={() => handleProductSaved("Product added to the shop.")}
              password={password}
            />
          )}
        </>
      )}
      <button className="admin-shop-link" onClick={() => navigate("/")} type="button">View storefront</button>
    </section>
    </>
  );
}

function ProductForm({ product, password, onAuthExpired, onSaved }) {
  const [images, setImages] = useState(product?.images || []);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function saveProduct(event) {
    event.preventDefault();
    setError("");
    setSaved(false);
    setIsSaving(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const selectedFiles = formData.getAll("images").filter((file) => file.size > 0);
      if (images.length + selectedFiles.length > 6) {
        throw new Error("A product can have no more than six images.");
      }
      if (selectedFiles.some((file) => file.size > 5 * 1024 * 1024)) {
        throw new Error("Each image must be 5 MB or smaller.");
      }

      const uploadedImages = await uploadProductImages(selectedFiles, password, onAuthExpired);
      const productData = {
        name: formData.get("name"),
        category: formData.get("category"),
        brand: formData.get("brand"),
        tag: formData.get("tag"),
        quantity: formData.get("quantity"),
        description: formData.get("description"),
        longDescription: formData.get("longDescription"),
        highlights: formData.get("highlights").split("\n").map((item) => item.trim()).filter(Boolean),
        currency: formData.get("currency"),
        price: formData.get("price") ? Number(formData.get("price")) : null,
        oldPrice: formData.get("oldPrice") ? Number(formData.get("oldPrice")) : null,
        isOnSale: formData.get("isOnSale") === "on",
        isBestSeller: formData.get("isBestSeller") === "on",
        rating: formData.get("rating") ? Number(formData.get("rating")) : null,
        reviewCount: formData.get("reviewCount") ? Number(formData.get("reviewCount")) : null,
        trustNote: formData.get("trustNote"),
        promoCode: formData.get("promoCode"),
        affiliateLink: formData.get("affiliateLink"),
        status: formData.get("status"),
        images: [...images, ...uploadedImages]
      };
      const response = await fetch(
        product ? `/api/products/${encodeURIComponent(product.id)}` : "/api/products",
        {
          method: product ? "PUT" : "POST",
          headers: {
            "Content-Type": "application/json",
            "x-admin-password": password
          },
          body: JSON.stringify(productData)
        }
      );
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401) onAuthExpired();
        throw new Error(result.error || "Product could not be saved.");
      }
      if (product) {
        onSaved();
      } else {
        form.reset();
        setImages([]);
        setSaved(true);
        onSaved();
      }
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="admin-form" onSubmit={saveProduct}>
      {product && (
        <p className="field-note product-id-note">
          Product ID: <code>{product.id}</code> (use this exact ID in future JSON imports)
        </p>
      )}
      <label>
        Product name
        <input autoComplete="off" defaultValue={product?.name || ""} maxLength="120" name="name" required />
      </label>
      <label>
        Category
        <input autoComplete="off" defaultValue={product?.category || ""} maxLength="60" name="category" placeholder="e.g. Hot Meals" required />
      </label>
      <label>
        Brand
        <input autoComplete="off" defaultValue={product?.brand || ""} maxLength="120" name="brand" placeholder="e.g. California Gold Nutrition" />
      </label>
      <label>
        Tag / group
        <input autoComplete="off" defaultValue={product?.tag || ""} maxLength="120" name="tag" placeholder="Optional grouping tag" />
      </label>
      <label>
        Quantity
        <input defaultValue={product?.quantity || ""} maxLength="120" name="quantity" placeholder="e.g. 464 g" />
      </label>
      <label>
        Short description
        <textarea defaultValue={product?.description || ""} maxLength="2000" name="description" rows="3" required />
      </label>
      <label>
        Long description
        <textarea
          defaultValue={product?.longDescription || ""}
          maxLength="5000"
          name="longDescription"
          placeholder="Add the full product description shown below its image."
          rows="6"
        />
      </label>
      <label>
        Product highlights (one per line, up to 3)
        <textarea
          defaultValue={product ? getProductHighlights(product).join("\n") : ""}
          maxLength="600"
          name="highlights"
          rows="4"
        />
      </label>
      <div className="admin-field-row">
        <label>
          Currency
          <select defaultValue={product?.currency || "EUR"} name="currency">
            <option value="EUR">EUR — Euro</option>
            <option value="USD">USD — US Dollar</option>
          </select>
        </label>
        <label>
          Price
          <input defaultValue={product?.price ?? ""} min="0" name="price" placeholder="e.g. 24.99" step="0.01" type="number" />
        </label>
      </div>
      <label>
        Old price
        <input defaultValue={product?.oldPrice ?? ""} min="0" name="oldPrice" placeholder="e.g. 29.99" step="0.01" type="number" />
      </label>
      <div className="admin-checkbox-row">
        <label>
          <input defaultChecked={product?.isOnSale === true} name="isOnSale" type="checkbox" />
          On sale
        </label>
        <label>
          <input defaultChecked={product?.isBestSeller === true} name="isBestSeller" type="checkbox" />
          Best seller
        </label>
      </div>
      <div className="admin-field-row">
        <label>
          Retailer rating (optional)
          <input defaultValue={product?.rating ?? ""} max="5" min="0" name="rating" placeholder="e.g. 4.8" step="0.1" type="number" />
        </label>
        <label>
          Review count (optional)
          <input defaultValue={product?.reviewCount ?? ""} min="0" name="reviewCount" placeholder="e.g. 1200" step="1" type="number" />
        </label>
      </div>
      <label>
        Trust note (optional; use verified information)
        <input defaultValue={product?.trustNote || ""} maxLength="180" name="trustNote" placeholder="e.g. Ships to your region" />
      </label>
      <label>
        Promo code (optional)
        <input autoComplete="off" defaultValue={product?.promoCode || ""} maxLength="60" name="promoCode" />
      </label>
      <label>
        Affiliate link
        <input defaultValue={product?.affiliateLink || ""} name="affiliateLink" placeholder="https://…" required type="url" />
      </label>
      <label>
        Status
        <select defaultValue={product?.status || "active"} name="status">
          <option value="active">Active — visible in the shop</option>
          <option value="inactive">Inactive — hidden from the shop</option>
        </select>
      </label>
      {images.length > 0 && (
        <div className="image-editor">
          <span className="image-editor-title">Current images</span>
          <div className="image-editor-list">
            {images.map((image, index) => (
              <div className="image-editor-item" key={`${image}-${index}`}>
                <img src={image} alt={`Product image ${index + 1}`} />
                <button
                  aria-label={`Remove image ${index + 1}`}
                  className="text-button"
                  onClick={() => setImages((current) => current.filter((_, imageIndex) => imageIndex !== index))}
                  type="button"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <label>
        {product ? "Add images" : "Product images"}
        <input accept="image/jpeg,image/png,image/webp,image/gif,image/avif" multiple name="images" type="file" />
        <span className="field-note">Images upload securely to Cloudinary. Up to 6 images total, max 5 MB each.</span>
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="form-success" role="status">Product added to the shop.</p>}
      <div className="form-actions">
        <button className="submit-button" disabled={isSaving} type="submit">
          {isSaving ? "Uploading and saving…" : product ? "Save changes" : "Add product"}
        </button>
        {product && <Link className="text-button" to="/admin/products">Cancel</Link>}
      </div>
    </form>
  );
}

function ProductImport({ password, onAuthExpired, onImported }) {
  const [isImporting, setIsImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [jsonText, setJsonText] = useState(JSON.stringify([{
    id: 1001,
    tag: "collagen",
    name: "Collagen",
    brand: "",
    category: "Supplements",
    quantity: "464 g",
    description: "Supports skin and joint health.",
    longDescription: "Full product description.",
    currency: "EUR",
    price: 24.99,
    oldPrice: 29.99,
    isOnSale: true,
    isBestSeller: false,
    highlights: [
      "Add a verified product fact.",
      "Add another product benefit or quality detail.",
      "Add a serving-size or value detail."
    ],
    affiliateLink: "https://www.iherb.com",
    images: [],
    status: "active",
    rating: null,
    reviewCount: null,
    trustNote: "",
    promoCode: ""
  }], null, 2));

  async function importFile(event) {
    event.preventDefault();
    setError("");
    setResult(null);
    setIsImporting(true);
    try {
      if (!jsonText.trim()) {
        throw new Error("Enter or load product JSON before importing.");
      }
      if (new Blob([jsonText]).size > 1024 * 1024) {
        throw new Error("The JSON text must be 1 MB or smaller.");
      }
      let payload;
      try {
        payload = JSON.parse(jsonText);
      } catch {
        throw new Error("The JSON text is not valid. Check brackets, commas, and quotation marks.");
      }
      const records = Array.isArray(payload) ? payload : payload?.products;
      if (!Array.isArray(records)) {
        throw new Error("The JSON file must contain an array of products or a products array.");
      }

      const response = await fetch("/api/products/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-password": password
        },
        body: JSON.stringify({ products: records })
      });
      const responseBody = await response.json();
      if (!response.ok) {
        if (response.status === 401) onAuthExpired();
        throw new Error(responseBody.error || "Products could not be imported.");
      }
      setResult(responseBody);
      onImported(responseBody);
    } catch (importError) {
      setError(importError.message);
    } finally {
      setIsImporting(false);
    }
  }

  async function loadJsonFile(event) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    setError("");
    if (file.size > 1024 * 1024) {
      setError("The JSON file must be 1 MB or smaller.");
      return;
    }
    try {
      setJsonText(await file.text());
      setResult(null);
    } catch {
      setError("The selected JSON file could not be read.");
    }
  }

  return (
    <div className="import-page">
      <p className="field-note">
        Import adds new products only. Existing IDs are skipped; change a skipped ID in the JSON file and retry to add it as a new product.
        Each product needs a unique numeric <code>id</code> (for example <code>1001</code>); use <code>tag</code> for a group/category label.
        Set <code>currency</code> to <code>EUR</code> or <code>USD</code>; prices use that currency. <code>isOnSale</code> / <code>isBestSeller</code> accept <code>true</code> or <code>false</code>.
      </p>
      <form className="admin-form" onSubmit={importFile}>
        <label>
          Product JSON (editable)
          <textarea
            aria-label="Product JSON to import"
            className="json-editor"
            onChange={(event) => {
              setJsonText(event.target.value);
              setResult(null);
            }}
            spellCheck="false"
            value={jsonText}
          />
          <span className="field-note">Paste or edit the JSON here. Use a JSON array for multiple products.</span>
        </label>
        <label>
          Load JSON file into editor (optional)
          <input accept=".json,application/json" onChange={loadJsonFile} type="file" />
          <span className="field-note">Up to 500 products per import. Status defaults to active; image URLs must be from this Cloudinary account.</span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="submit-button" disabled={isImporting} type="submit">
          {isImporting ? "Importing…" : "Import products"}
        </button>
      </form>
      {result && (
        <div className="import-result" role="status">
          <p>Imported {result.imported}; skipped {result.skipped.length}.</p>
          {result.skipped.length > 0 && (
            <div className="import-skipped">
              <strong>Skipped entries:</strong>
              <ul>
                {result.skipped.map((item) => (
                  <li key={`${item.index}-${item.id}`}>
                    Row {item.index} (ID: <code>{item.id}</code>): {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProductManager({ products, loading, onMove, onDelete }) {
  const [draggedId, setDraggedId] = useState("");

  if (loading) return <p className="message">Loading products…</p>;
  if (!products.length) return <p className="message">There are no products to manage yet.</p>;

  return (
    <div className="managed-products">
      <p className="field-note">Newest products appear first until you change the order. Drag a row or use the arrow buttons to reorder.</p>
      {products.map((product, index) => (
        <article
          className="managed-product"
          draggable
          key={product.id}
          onDragStart={() => setDraggedId(product.id)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (draggedId) {
              const draggedIndex = products.findIndex((item) => item.id === draggedId);
              onMove(draggedId, draggedIndex < index ? index - 1 : index);
            }
            setDraggedId("");
          }}
          onDragEnd={() => setDraggedId("")}
        >
          {product.images?.[0] ? (
            <img className="managed-product-image" src={product.images[0]} alt="" />
          ) : (
            <div className="managed-product-placeholder" aria-hidden="true">{product.category.slice(0, 1)}</div>
          )}
          <div className="managed-product-copy">
            <strong>{product.name}</strong>
            <span>{product.category}</span>
            <span>ID: {product.id}{product.tag ? ` · Tag: ${product.tag}` : ""}</span>
            <span>{product.createdAt ? new Date(product.createdAt).toLocaleDateString() : "Date unavailable"}</span>
          </div>
          <div className="managed-product-actions">
            <span className={`status-badge ${product.status === "inactive" ? "inactive" : "active"}`}>
              {product.status || "active"}
            </span>
            <button aria-label={`Move ${product.name} up`} className="text-button" disabled={index === 0} onClick={() => onMove(product.id, index - 1)} type="button">↑</button>
            <button aria-label={`Move ${product.name} down`} className="text-button" disabled={index === products.length - 1} onClick={() => onMove(product.id, index + 1)} type="button">↓</button>
            <Link className="text-button" to={`/admin/products/${encodeURIComponent(product.id)}/edit`}>Edit</Link>
            <button className="text-button delete-button" onClick={() => onDelete(product)} type="button">Delete</button>
          </div>
        </article>
      ))}
    </div>
  );
}

function AppRoutes() {
  return (
    <>
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<ShopPage />} />
          <Route path="/products/:id" element={<ProductPage />} />
          <Route path="/about-contact" element={<AboutContactPage />} />
          <Route path="/privacy-terms-disclosure" element={<PrivacyTermsPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/admin/import" element={<AdminPage />} />
          <Route path="/admin/products" element={<AdminPage />} />
          <Route path="/admin/settings" element={<AdminPage />} />
          <Route path="/admin/products/:productId/edit" element={<AdminPage />} />
          <Route path="*" element={<p className="page-message">Page not found. <Link to="/">Back to main</Link></p>} />
        </Routes>
      </main>
      <footer>
        <p>Your well-being is your number one priority. Every day counts.</p>
        <p>© 2026 JenkiLee. All rights reserved. Disclosure: We may earn a small commission from the retailer if you buy through our links, at no extra cost to you. You may also be eligible for a discount through the retailer.</p>
        <p className="footer-legal-links">
          <Link to="/about-contact">About &amp; Contact</Link>
          <span aria-hidden="true">•</span>
          <Link to="/privacy-terms-disclosure">Privacy, Terms &amp; Disclosure</Link>
        </p>
      </footer>
      <RecommendationAssistant />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
