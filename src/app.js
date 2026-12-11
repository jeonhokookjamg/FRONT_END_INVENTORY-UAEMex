'use strict';
/**
 * FRONT_END_INVENTORY-UAEMex · src/app.js
 * Panel de inventario.
 *
 * Funciona en dos modos:
 *  1) Modo API: consume BACK_END_INVENTORY-UAEMex
 *     (mismo origen si el back sirve el front, o http://localhost:3000).
 *  2) Modo demo: si la API no responde (p. ej. sitio estático publicado),
 *     trabaja con datos locales en localStorage y datos de ejemplo.
 * La lógica de movimientos y estadísticas es la misma en ambos modos.
 */

const DEMO_KEY = 'uaemex_inventory_demo_v1';
const CATEGORIAS_BASE = ['Electrónica', 'Oficina', 'Deportes', 'Hogar', 'Alimentos', 'Ropa', 'Herramientas', 'General'];

const state = {
  mode: 'demo',          // 'api' | 'demo'
  apiBase: null,         // p. ej. 'http://localhost:3000/api'
  products: [],
  movements: [],
  demo: null,            // { products, movements, nextId, nextMovementId }
  pendingDeleteId: null,
};

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

const $ = (sel) => document.querySelector(sel);

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const moneyFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const numFmt = new Intl.NumberFormat('es-MX');
const formatMoney = (n) => moneyFmt.format(Number(n) || 0);
const formatNum = (n) => numFmt.format(Number(n) || 0);

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

function productStatus(p) {
  if (p.stock <= 0) return 'agotado';
  if (p.stock <= (p.stockMinimo || 0)) return 'bajo';
  return 'ok';
}

const STATUS_LABEL = { ok: 'En stock', bajo: 'Stock bajo', agotado: 'Agotado' };

function toast(msg, isError = false) {
  const wrap = $('#toastWrap');
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' toast-error' : '');
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

/* ------------------------------------------------------------------ */
/* Modo demo (localStorage)                                            */
/* ------------------------------------------------------------------ */

function seedDemo() {
  const ahora = new Date().toISOString();
  const products = [
    { nombre: 'Laptop HP Pavilion 15', sku: 'ELEC-001', categoria: 'Electrónica', precio: 14500, stock: 12, stockMinimo: 3, descripcion: 'Laptop de 15.6 pulgadas, 16 GB RAM, SSD 512 GB.' },
    { nombre: 'Mouse inalámbrico Logitech M185', sku: 'ELEC-002', categoria: 'Electrónica', precio: 350, stock: 48, stockMinimo: 10, descripcion: 'Mouse óptico inalámbrico USB.' },
    { nombre: 'Teclado mecánico RGB', sku: 'ELEC-003', categoria: 'Electrónica', precio: 899, stock: 5, stockMinimo: 8, descripcion: 'Teclado mecánico con switches rojos e iluminación RGB.' },
    { nombre: 'Silla ergonómica de oficina', sku: 'OFIC-001', categoria: 'Oficina', precio: 3200, stock: 7, stockMinimo: 2, descripcion: 'Silla con soporte lumbar y ruedas reforzadas.' },
    { nombre: 'Paquete de hojas blancas (500)', sku: 'OFIC-002', categoria: 'Oficina', precio: 120, stock: 0, stockMinimo: 15, descripcion: 'Papel bond tamaño carta, paquete con 500 hojas.' },
    { nombre: 'Balón de fútbol No. 5', sku: 'DEP-001', categoria: 'Deportes', precio: 450, stock: 20, stockMinimo: 5, descripcion: 'Balón cosido a máquina para entrenamiento.' },
  ].map((p, i) => ({ id: i + 1, ...p, creado: ahora, actualizado: ahora }));

  return { nextId: products.length + 1, nextMovementId: 1, products, movements: [] };
}

function loadDemo() {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data.products) && Array.isArray(data.movements)) return data;
    }
  } catch { /* datos corruptos: se regeneran */ }
  const data = seedDemo();
  saveDemo(data);
  return data;
}

function saveDemo(data) {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(data)); } catch { /* sin almacenamiento */ }
}

/* ------------------------------------------------------------------ */
/* Capa de datos: API o demo, misma interfaz                           */
/* ------------------------------------------------------------------ */

async function fetchWithTimeout(url, options = {}, ms = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function detectApi() {
  const candidates = [];
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    candidates.push(location.origin);
  }
  if (!candidates.includes('http://localhost:3000')) {
    candidates.push('http://localhost:3000');
  }
  for (const base of candidates) {
    try {
      const res = await fetchWithTimeout(`${base}/api/products`, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data)) return `${base}/api`;
    } catch { /* probar siguiente candidato */ }
  }
  return null;
}

async function apiRequest(path, options = {}) {
  const res = await fetchWithTimeout(`${state.apiBase}${path}`, {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    ...options,
  }, 6000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status} al contactar la API.`);
  return data;
}

const store = {
  async loadAll() {
    if (state.mode === 'api') {
      const [products, movements] = await Promise.all([
        apiRequest('/products'),
        apiRequest('/movements'),
      ]);
      state.products = products;
      state.movements = movements;
    } else {
      state.demo = loadDemo();
      state.products = state.demo.products;
      state.movements = [...state.demo.movements].reverse();
    }
  },

  async createProduct(payload) {
    if (state.mode === 'api') return apiRequest('/products', { method: 'POST', body: JSON.stringify(payload) });
    const ahora = new Date().toISOString();
    const product = { id: state.demo.nextId++, creado: ahora, actualizado: ahora, ...payload };
    state.demo.products.push(product);
    saveDemo(state.demo);
    return product;
  },

  async updateProduct(id, payload) {
    if (state.mode === 'api') return apiRequest(`/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    const p = state.demo.products.find((x) => x.id === id);
    if (!p) throw new Error('Producto no encontrado.');
    Object.assign(p, payload, { actualizado: new Date().toISOString() });
    saveDemo(state.demo);
    return p;
  },

  async deleteProduct(id) {
    if (state.mode === 'api') return apiRequest(`/products/${id}`, { method: 'DELETE' });
    const idx = state.demo.products.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error('Producto no encontrado.');
    state.demo.products.splice(idx, 1);
    saveDemo(state.demo);
    return { ok: true };
  },

  async registerMovement(id, { type, quantity, note }) {
    if (state.mode === 'api') {
      return apiRequest(`/products/${id}/movements`, {
        method: 'POST',
        body: JSON.stringify({ type, quantity, note }),
      });
    }
    const p = state.demo.products.find((x) => x.id === id);
    if (!p) throw new Error('Producto no encontrado.');
    if (type === 'salida' && quantity > p.stock) {
      throw new Error(`Stock insuficiente: solo hay ${p.stock} unidades de "${p.nombre}".`);
    }
    p.stock += type === 'entrada' ? quantity : -quantity;
    p.actualizado = new Date().toISOString();
    const movement = {
      id: state.demo.nextMovementId++,
      productId: p.id,
      producto: p.nombre,
      sku: p.sku || '',
      type,
      quantity,
      note: note || '',
      stockResultante: p.stock,
      fecha: new Date().toISOString(),
    };
    state.demo.movements.push(movement);
    saveDemo(state.demo);
    return { movement, producto: p };
  },
};

/* ------------------------------------------------------------------ */
/* Render                                                              */
/* ------------------------------------------------------------------ */

function computeStats() {
  const totalProductos = state.products.length;
  const totalUnidades = state.products.reduce((s, p) => s + (Number(p.stock) || 0), 0);
  const valorInventario = state.products.reduce((s, p) => s + (Number(p.stock) || 0) * (Number(p.precio) || 0), 0);
  const stockBajo = state.products.filter((p) => productStatus(p) === 'bajo').length;
  const agotados = state.products.filter((p) => productStatus(p) === 'agotado').length;
  return { totalProductos, totalUnidades, valorInventario, stockBajo, agotados };
}

function renderStats() {
  const s = computeStats();
  $('#statProductos').textContent = formatNum(s.totalProductos);
  $('#statUnidades').textContent = formatNum(s.totalUnidades);
  $('#statValor').textContent = formatMoney(s.valorInventario);
  $('#statAlertas').textContent = formatNum(s.stockBajo + s.agotados);
  $('#statAgotados').textContent = s.agotados > 0 ? `${s.agotados} agotado(s) · ${s.stockBajo} con stock bajo` : '';
}

function allCategories() {
  const set = new Set(CATEGORIAS_BASE);
  state.products.forEach((p) => { if (p.categoria) set.add(p.categoria); });
  return [...set].sort((a, b) => a.localeCompare(b, 'es'));
}

function renderCategoryFilter() {
  const select = $('#selectCategoria');
  const current = select.value;
  select.innerHTML = '<option value="">Todas las categorías</option>' +
    allCategories().map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  select.value = [...select.options].some((o) => o.value === current) ? current : '';

  $('#listaCategorias').innerHTML =
    allCategories().map((c) => `<option value="${escapeHtml(c)}">`).join('');
}

function getVisibleProducts() {
  const q = $('#inputBuscar').value.toLowerCase().trim();
  const categoria = $('#selectCategoria').value;
  const orden = $('#selectOrden').value;

  let list = state.products.filter((p) => {
    const matchesQ = !q ||
      p.nombre.toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.descripcion || '').toLowerCase().includes(q);
    const matchesCat = !categoria || p.categoria === categoria;
    return matchesQ && matchesCat;
  });

  const by = {
    'nombre-asc': (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
    'nombre-desc': (a, b) => b.nombre.localeCompare(a.nombre, 'es'),
    'precio-asc': (a, b) => a.precio - b.precio,
    'precio-desc': (a, b) => b.precio - a.precio,
    'stock-asc': (a, b) => a.stock - b.stock,
    'stock-desc': (a, b) => b.stock - a.stock,
    'recientes': (a, b) => new Date(b.actualizado || 0) - new Date(a.actualizado || 0),
  };
  list = list.sort(by[orden] || by['nombre-asc']);
  return list;
}

function renderTable() {
  const list = getVisibleProducts();
  const tbody = $('#tbodyProductos');
  $('#sinResultados').hidden = list.length > 0;

  tbody.innerHTML = list.map((p) => {
    const status = productStatus(p);
    return `<tr>
      <td>
        <span class="prod-nombre">${escapeHtml(p.nombre)}</span>
        <span class="prod-sku">${escapeHtml(p.sku || 'Sin SKU')}${p.descripcion ? ' · ' + escapeHtml(p.descripcion) : ''}</span>
      </td>
      <td>${escapeHtml(p.categoria || 'General')}</td>
      <td class="num">${formatMoney(p.precio)}</td>
      <td class="num"><strong>${formatNum(p.stock)}</strong> <span class="prod-sku">mín. ${formatNum(p.stockMinimo || 0)}</span></td>
      <td><span class="badge badge-${status}">${STATUS_LABEL[status]}</span></td>
      <td>${formatDate(p.actualizado)}</td>
      <td class="acciones-col">
        <div class="acciones">
          <button class="btn btn-sm" type="button" data-action="movimiento" data-id="${p.id}">Movimiento</button>
          <button class="btn btn-sm" type="button" data-action="editar" data-id="${p.id}">Editar</button>
          <button class="btn btn-sm" type="button" data-action="eliminar" data-id="${p.id}">Eliminar</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function renderMovements() {
  const list = state.movements.slice(0, 50);
  $('#sinMovimientos').hidden = list.length > 0;
  $('#tbodyMovimientos').innerHTML = list.map((m) => `<tr>
    <td>${formatDate(m.fecha)}</td>
    <td><span class="prod-nombre">${escapeHtml(m.producto || '')}</span><span class="prod-sku">${escapeHtml(m.sku || '')}</span></td>
    <td><span class="badge badge-${m.type === 'entrada' ? 'entrada' : 'salida'}">${m.type === 'entrada' ? 'Entrada' : 'Salida'}</span></td>
    <td class="num">${m.type === 'entrada' ? '+' : '−'}${formatNum(m.quantity)}</td>
    <td>${escapeHtml(m.note || '—')}</td>
    <td class="num">${formatNum(m.stockResultante)}</td>
  </tr>`).join('');
}

function renderAll() {
  renderStats();
  renderCategoryFilter();
  renderTable();
  renderMovements();
}

async function refresh(showError = true) {
  try {
    await store.loadAll();
    renderAll();
  } catch (err) {
    if (showError) toast(err.message, true);
  }
}

/* ------------------------------------------------------------------ */
/* Modales                                                             */
/* ------------------------------------------------------------------ */

function openModal(id) { $(id).hidden = false; }
function closeModal(el) { el.closest('.overlay').hidden = true; }

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn));
});
document.querySelectorAll('.overlay').forEach((overlay) => {
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.hidden = true; });
});

function showFormError(id, msg) {
  const el = $(id);
  el.textContent = msg || '';
  el.hidden = !msg;
}

/* --- Producto: crear / editar --- */
function openProductModal(product = null) {
  $('#productModalTitle').textContent = product ? 'Editar producto' : 'Nuevo producto';
  $('#prodId').value = product ? product.id : '';
  $('#prodNombre').value = product ? product.nombre : '';
  $('#prodSku').value = product ? (product.sku || '') : '';
  $('#prodCategoria').value = product ? (product.categoria || '') : '';
  $('#prodPrecio').value = product ? product.precio : '';
  $('#prodStock').value = product ? product.stock : '';
  $('#prodStockMinimo').value = product ? (product.stockMinimo || 0) : '';
  $('#prodDescripcion').value = product ? (product.descripcion || '') : '';
  showFormError('#formError', '');
  openModal('#productModal');
  $('#prodNombre').focus();
}

$('#btnNuevo').addEventListener('click', () => openProductModal());

$('#formProducto').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#prodId').value ? Number($('#prodId').value) : null;
  const payload = {
    nombre: $('#prodNombre').value.trim(),
    sku: $('#prodSku').value.trim(),
    categoria: $('#prodCategoria').value.trim() || 'General',
    precio: Number($('#prodPrecio').value),
    stock: Number($('#prodStock').value),
    stockMinimo: Number($('#prodStockMinimo').value || 0),
    descripcion: $('#prodDescripcion').value.trim(),
  };
  if (!payload.nombre) return showFormError('#formError', 'El nombre es obligatorio.');
  if (!Number.isFinite(payload.precio) || payload.precio < 0) return showFormError('#formError', 'El precio debe ser un número mayor o igual a 0.');
  if (!Number.isFinite(payload.stock) || payload.stock < 0) return showFormError('#formError', 'El stock debe ser un entero mayor o igual a 0.');

  try {
    if (id) {
      await store.updateProduct(id, payload);
      toast('Producto actualizado correctamente.');
    } else {
      await store.createProduct(payload);
      toast('Producto agregado al inventario.');
    }
    $('#productModal').hidden = true;
    await refresh();
  } catch (err) {
    showFormError('#formError', err.message);
  }
});

/* --- Movimiento de stock --- */
function openMovementModal(product) {
  $('#movementModalTitle').textContent = 'Registrar movimiento';
  $('#movProductId').value = product.id;
  $('#movProductoNombre').textContent = `${product.nombre} · Stock actual: ${formatNum(product.stock)} unidades`;
  $('#movTipo').value = 'entrada';
  $('#movCantidad').value = '';
  $('#movNota').value = '';
  showFormError('#movError', '');
  openModal('#movementModal');
  $('#movCantidad').focus();
}

$('#formMovimiento').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = Number($('#movProductId').value);
  const payload = {
    type: $('#movTipo').value,
    quantity: Number($('#movCantidad').value),
    note: $('#movNota').value.trim(),
  };
  if (!Number.isFinite(payload.quantity) || payload.quantity <= 0) {
    return showFormError('#movError', 'La cantidad debe ser un entero mayor a 0.');
  }
  try {
    await store.registerMovement(id, payload);
    toast(`Movimiento de ${payload.type} registrado.`);
    $('#movementModal').hidden = true;
    await refresh();
  } catch (err) {
    showFormError('#movError', err.message);
  }
});

/* --- Eliminar --- */
function openConfirmModal(product) {
  state.pendingDeleteId = product.id;
  $('#confirmText').textContent =
    `¿Seguro que deseas eliminar "${product.nombre}"? Esta acción no se puede deshacer.`;
  openModal('#confirmModal');
}

$('#btnConfirmarEliminar').addEventListener('click', async () => {
  const id = state.pendingDeleteId;
  if (!id) return;
  try {
    await store.deleteProduct(id);
    toast('Producto eliminado.');
    $('#confirmModal').hidden = true;
    state.pendingDeleteId = null;
    await refresh();
  } catch (err) {
    toast(err.message, true);
  }
});

/* --- Acciones de la tabla (delegación) --- */
$('#tbodyProductos').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const product = state.products.find((p) => p.id === id);
  if (!product) return;
  if (btn.dataset.action === 'editar') openProductModal(product);
  if (btn.dataset.action === 'movimiento') openMovementModal(product);
  if (btn.dataset.action === 'eliminar') openConfirmModal(product);
});

/* --- Filtros --- */
$('#inputBuscar').addEventListener('input', renderTable);
$('#selectCategoria').addEventListener('change', renderTable);
$('#selectOrden').addEventListener('change', renderTable);

/* ------------------------------------------------------------------ */
/* Inicio                                                              */
/* ------------------------------------------------------------------ */

async function init() {
  const status = $('#connStatus');
  const apiBase = await detectApi();
  if (apiBase) {
    state.mode = 'api';
    state.apiBase = apiBase;
    status.textContent = 'Conectado a la API';
    $('#modeBadge').hidden = true;
  } else {
    state.mode = 'demo';
    status.textContent = 'Sin conexión con la API';
    $('#modeBadge').hidden = false;
  }
  await refresh(false);
}

document.addEventListener('DOMContentLoaded', init);
