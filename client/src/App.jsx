import { useEffect, useMemo, useState } from "react";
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
      <Link className="brand" to="/">well<span>ness</span></Link>
      <nav aria-label="Main navigation">
        <Link to="/">Catalog</Link>
        <Link className="admin-link" to="/admin">Admin</Link>
      </nav>
    </header>
  );
}

function ProductTile({ product }) {
  const hasImage = Boolean(product.images?.[0]);
  return (
    <Link className="product-card-preview" to={`/products/${product.id}`}>
      <span className="preview-image-stage">
        {hasImage ? (
          <img src={product.images[0]} alt={`${product.name} product`} />
        ) : (
          <span className="preview-art" aria-hidden="true">
            <span className="preview-cube" />
          </span>
        )}
        <span className="preview-action" aria-hidden="true">View product <span>↗</span></span>
      </span>
      <span className="preview-copy">
        <span className="preview-category">{product.category}</span>
        <span className="preview-title">{product.name}</span>
        {product.quantity && <span className="preview-quantity">{product.quantity}</span>}
      </span>
    </Link>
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
      <section className="intro">
        <p className="eyebrow">Thoughtful picks for feeling your best</p>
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
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/products/${encodeURIComponent(id)}`)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Product not found." : "Product could not be loaded.");
        }
        return response.json();
      })
      .then(setProduct)
      .catch((loadError) => setError(loadError.message));
  }, [id]);

  if (error) {
    return <p className="page-message" role="alert">{error} <Link to="/">Back to shop</Link></p>;
  }
  if (!product) {
    return <p className="page-message">Loading product…</p>;
  }

  return (
    <section className="detail-layout">
      <div className="detail-gallery">
        {product.images?.length ? (
          product.images.map((image, index) => (
            <img key={`${image}-${index}`} src={image} alt={`${product.name} ${index + 1}`} />
          ))
        ) : (
          <div className="detail-art" aria-hidden="true">
            <span className="detail-cube" />
          </div>
        )}
      </div>
      <div className="detail-copy">
        <Link className="back-link" to="/">← Back to shop</Link>
        <p className="eyebrow">{product.category}</p>
        <h1>{product.name}</h1>
        {product.quantity && <p className="detail-quantity">{product.quantity}</p>}
        <p className="detail-description">{product.description}</p>
        {product.longDescription && <p className="detail-long-description">{product.longDescription}</p>}
        {product.affiliateLink && (
          <a className="affiliate-link" href={product.affiliateLink} target="_blank" rel="noreferrer">
            View product at retailer <span aria-hidden="true">↗</span>
          </a>
        )}
        <p className="affiliate-note">We may earn a commission if you purchase through this link.</p>
      </div>
    </section>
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
  const mode = productId
    ? "edit"
    : location.pathname === "/admin/products"
      ? "manage"
      : location.pathname === "/admin/import"
        ? "import"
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
    if (!isAuthenticated || mode === "add") return;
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

  const editedProduct = productId ? products.find((product) => product.id === productId) : null;

  return (
    <section className="admin-page">
      <Link className="back-link" to="/">← Back to shop</Link>
      <div className="admin-heading">
        <div>
          <p className="eyebrow">Store management</p>
          <h1>{isAuthenticated ? mode === "manage" ? "Manage products" : mode === "edit" ? "Edit product" : "Add a product" : "Admin sign in"}</h1>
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
          <nav className="admin-tabs" aria-label="Product management">
            <Link className={mode === "add" ? "active" : ""} to="/admin">Add product</Link>
            <Link className={mode === "import" ? "active" : ""} to="/admin/import">Import JSON</Link>
            <Link className={mode !== "add" && mode !== "import" ? "active" : ""} to="/admin/products">Manage products</Link>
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
        tag: formData.get("tag"),
        quantity: formData.get("quantity"),
        description: formData.get("description"),
        longDescription: formData.get("longDescription"),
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
        <textarea defaultValue={product?.longDescription || ""} maxLength="5000" name="longDescription" rows="6" />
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
      <button className="submit-button" disabled={isSaving} type="submit">
        {isSaving ? "Uploading and saving…" : product ? "Save changes" : "Add product"}
      </button>
    </form>
  );
}

function ProductImport({ password, onAuthExpired, onImported }) {
  const [isImporting, setIsImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [jsonText, setJsonText] = useState(JSON.stringify([{
    id: "product-collagen-01",
    tag: "collagen",
    name: "Collagen",
    category: "Supplements",
    quantity: "464 g",
    description: "Supports skin and joint health.",
    longDescription: "Full product description.",
    affiliateLink: "https://www.iherb.com",
    images: [],
    status: "active"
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
        Each product needs a unique <code>id</code>; use <code>tag</code> for a group/category label.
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
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/admin/import" element={<AdminPage />} />
          <Route path="/admin/products" element={<AdminPage />} />
          <Route path="/admin/products/:productId/edit" element={<AdminPage />} />
          <Route path="*" element={<p className="page-message">Page not found. <Link to="/">Back to shop</Link></p>} />
        </Routes>
      </main>
      <footer>Take good care, one day at a time.</footer>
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
