const STORAGE_KEYS = {
  appState: 'pharmacyAppState',
  cart: 'pharmacyCart',
  sessionUserId: 'pharmacySessionUserId',
  activityFeedResetVersion: 'pharmacyActivityFeedResetVersion',
  inventoryResetVersion: 'pharmacyInventoryResetVersion'
};

const ACTIVITY_FEED_RESET_VERSION = '2026-04-02-notifications-audit-reset';
const INVENTORY_RESET_VERSION = '2026-04-03-realistic-stock-levels-reset';
const AUDIT_LOG_RESET_VERSION = '2026-04-03-audit-log-cleared';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createDateKey(dateInput = new Date()) {
  const date = new Date(dateInput);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatRelativeTime(dateInput) {
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const diffMinutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes} min${diffMinutes === 1 ? '' : 's'} ago`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return date.toLocaleDateString();
}

function createTemporaryPassword() {
  const fragment = Math.random().toString(36).slice(-4).toUpperCase();
  return `Pharma${fragment}!`;
}

function normalizeProduct(product, fallbackId = Date.now()) {
  const category = product.category === 'Medical Supply' ? 'Medical Supply' : 'Medicine';
  const dosageForm = String(
    product.dosageForm || (category === 'Medical Supply' ? 'Medical Supply' : 'Tablet')
  ).trim() || (category === 'Medical Supply' ? 'Medical Supply' : 'Tablet');
  const rawBarcode = String(product.barcode || '').trim();
  const rawExpiration = String(product.expiration || '').replace(/-/g, '');
  const batchId = String(product.batchId || '').trim()
    || (category === 'Medical Supply' ? rawBarcode : `${rawBarcode}-${rawExpiration}`.trim());
  return {
    id: Number(product.id) || fallbackId,
    name: String(product.name || '').trim(),
    barcode: rawBarcode,
    batchId,
    price: Number(product.price) || 0,
    stock: Math.max(0, Number(product.stock) || 0),
    expiration: product.expiration || '',
    shelf: String(product.shelf || '').trim(),
    supplierName: String(product.supplierName || product.supplier || 'Unassigned Supplier').trim() || 'Unassigned Supplier',
    supplierContact: String(product.supplierContact || '').trim(),
    type: product.type === 'RX' ? 'RX' : 'OTC',
    category,
    dosageForm,
    imageUrl: String(product.imageUrl || product.image || '').trim()
  };
}

function getReorderQuantity(product) {
  return Math.max(40 - product.stock, 12);
}

function groupProductsBySupplier(products = []) {
  const supplierMap = products.reduce((groups, product) => {
    const supplierName = String(product.supplierName || 'Unassigned Supplier').trim() || 'Unassigned Supplier';
    const supplierContact = String(product.supplierContact || '').trim();
    if (!groups.has(supplierName)) {
      groups.set(supplierName, {
        supplierName,
        supplierContact,
        items: []
      });
    }

    groups.get(supplierName).items.push(product);
    return groups;
  }, new Map());

  return Array.from(supplierMap.values())
    .map((group) => ({
      ...group,
      items: group.items.slice().sort((left, right) => left.name.localeCompare(right.name))
    }))
    .sort((left, right) => left.supplierName.localeCompare(right.supplierName));
}

function getSupplierDirectory(products = []) {
  return Array.from(
    products.reduce((directory, product) => {
      const supplierName = String(product.supplierName || '').trim();
      const supplierContact = String(product.supplierContact || '').trim();
      if (!supplierName || supplierName === 'Unassigned Supplier') return directory;
      if (!directory.has(supplierName)) {
        directory.set(supplierName, {
          supplierName,
          supplierContact
        });
      } else if (!directory.get(supplierName).supplierContact && supplierContact) {
        directory.get(supplierName).supplierContact = supplierContact;
      }
      return directory;
    }, new Map()).values()
  ).sort((left, right) => left.supplierName.localeCompare(right.supplierName));
}

function renderSupplierGroupedReorderRows(products = []) {
  const groups = groupProductsBySupplier(products.filter((item) => item.stock <= 20));
  if (!groups.length) {
    return '<tr><td colspan="5" class="text-center text-muted py-4">No reorder items at this time.</td></tr>';
  }

  return groups.map((group) => {
    const supplierNote = group.supplierContact
      ? `Contact: ${escapeHtml(group.supplierContact)}`
      : 'No supplier contact saved';
    const itemRows = group.items.map((item) => {
      const status = getStatus(item);
      const severity = getReportSeverityMeta(status.label);
      return `
      <tr class="${severity.rowClassName}">
        <td>${escapeHtml(item.name)}</td>
        <td>${item.stock}</td>
        <td>${renderReportSeverityBadge(status.label, `${status.className} rounded-pill`)}</td>
        <td>${getReorderQuantity(item)}</td>
        <td>${escapeHtml(item.shelf)}</td>
      </tr>
    `;
    }).join('');

    return `
      <tr class="table-light">
        <td colspan="5">
          <div class="fw-semibold">${escapeHtml(group.supplierName)}</div>
          <small class="text-muted">${supplierNote}</small>
        </td>
      </tr>
      ${itemRows}
    `;
  }).join('');
}

function renderSupplierGroupedReorderCards(products = [], emptyMessage = 'No reorder alerts right now.') {
  const groups = groupProductsBySupplier(products);
  if (!groups.length) {
    return `<div class="text-muted small">${escapeHtml(emptyMessage)}</div>`;
  }

  return groups.map((group) => {
    const supplierMeta = group.supplierContact
      ? `${group.supplierContact} | ${group.items.length} item${group.items.length === 1 ? '' : 's'}`
      : `${group.items.length} item${group.items.length === 1 ? '' : 's'}`;
    const itemsHtml = group.items.map((item) => `
      <div class="reorder-group-row d-flex justify-content-between align-items-start gap-3 border-top">
        <div>
          <h6 class="fw-semibold mb-1">${escapeHtml(item.name)}</h6>
          <p class="text-muted small mb-0">Shelf ${escapeHtml(item.shelf)} | Reorder ${getReorderQuantity(item)} units</p>
        </div>
        <span class="badge ${getStatus(item).className} rounded-pill">${item.stock} left</span>
      </div>
    `).join('');

    return `
      <div class="alert-item">
        <div class="mb-2">
          <h6 class="fw-bold mb-1">${escapeHtml(group.supplierName)}</h6>
          <p class="text-muted small mb-0">${escapeHtml(supplierMeta)}</p>
        </div>
        ${itemsHtml}
      </div>
    `;
  }).join('');
}

function normalizeNotification(notification, fallbackId = `note-${Date.now()}`) {
  const createdAt = notification.createdAt || new Date().toISOString();
  return {
    id: notification.id || fallbackId,
    title: notification.title || 'System notification',
    message: notification.message || '',
    level: notification.level || 'info',
    createdAt,
    time: notification.time || formatRelativeTime(createdAt)
  };
}

function normalizeTransaction(transaction, fallbackId = `TXN-${Date.now()}`) {
  const createdAt = transaction.createdAt || new Date().toISOString();
  const items = Array.isArray(transaction.items)
    ? transaction.items.map((item) => ({
        productId: Number(item.productId || item.id) || 0,
        name: item.name || 'Unknown product',
        type: item.type === 'RX' ? 'RX' : 'OTC',
        category: item.category === 'Medical Supply' ? 'Medical Supply' : 'Medicine',
        dosageForm: String(item.dosageForm || '').trim() || 'N/A',
        qty: Math.max(1, Number(item.qty) || 1),
        price: Number(item.price) || 0
      }))
    : [];
  const total = Number(transaction.total) || 0;
  const payment = Number(transaction.payment) || total;
  return {
    id: transaction.id || fallbackId,
    createdAt,
    items,
    subtotal: Number(transaction.subtotal) || 0,
    discount: Math.max(0, Number(transaction.discount) || 0),
    total,
    paymentMethod: transaction.paymentMethod === 'online' ? 'online' : 'cash',
    payment,
    change: Math.max(0, Number(transaction.change) || payment - total)
  };
}

const USER_ROLES = ['admin', 'pharmacist', 'staff'];
const USER_STATUSES = ['Active', 'Idle', 'Inactive'];

function normalizeUser(account, fallbackId = `user-${Date.now()}`) {
  const role = USER_ROLES.includes(account.role) ? account.role : 'staff';
  return {
    id: account.id || fallbackId,
    name: String(account.name || '').trim(),
    username: String(account.username || '').trim(),
    email: String(account.email || '').trim(),
    role,
    shift: '8:00 AM - 5:00 PM',
    status: 'Active',
    lastLogin: account.lastLogin || '',
    createdAt: account.createdAt || new Date().toISOString()
  };
}

function normalizeAuditEntry(entry, fallbackId = `audit-${Date.now()}`) {
  const createdAt = entry.createdAt || new Date().toISOString();
  return {
    id: entry.id || fallbackId,
    createdAt,
    actorName: String(entry.actorName || 'System').trim() || 'System',
    actorRole: USER_ROLES.includes(entry.actorRole) ? entry.actorRole : 'system',
    action: String(entry.action || 'Activity recorded').trim() || 'Activity recorded',
    module: String(entry.module || 'System').trim() || 'System',
    details: String(entry.details || '').trim(),
    level: entry.level || 'info'
  };
}

function createSeedUsers() {
  const now = Date.now();
  return [
    normalizeUser({
      id: 'user-admin-1',
      name: 'Angela Cruz',
      username: 'angela.cruz',
      email: 'angela.cruz@lamedicalsupplies.com',
      role: 'admin',
      shift: '8:00 AM - 5:00 PM',
      status: 'Active',
      lastLogin: new Date(now - 50 * 60000).toISOString(),
      createdAt: new Date(now - 45 * 86400000).toISOString()
    }, 'user-admin-1'),
    normalizeUser({
      id: 'user-pharmacist-1',
      name: 'Marco Santos',
      username: 'marco.santos',
      email: 'marco.santos@lamedicalsupplies.com',
      role: 'pharmacist',
      shift: '9:00 AM - 6:00 PM',
      status: 'Active',
      lastLogin: new Date(now - 85 * 60000).toISOString(),
      createdAt: new Date(now - 32 * 86400000).toISOString()
    }, 'user-pharmacist-1'),
    normalizeUser({
      id: 'user-staff-1',
      name: 'Leah Gomez',
      username: 'leah.gomez',
      email: 'leah.gomez@lamedicalsupplies.com',
      role: 'staff',
      shift: '1:00 PM - 10:00 PM',
      status: 'Idle',
      lastLogin: new Date(now - 21 * 3600000).toISOString(),
      createdAt: new Date(now - 18 * 86400000).toISOString()
    }, 'user-staff-1')
  ];
}

function createSeedAuditTrail(users, products) {
  const now = Date.now();
  return [
    normalizeAuditEntry({
      id: 'audit-seed-1',
      createdAt: new Date(now - 26 * 3600000).toISOString(),
      actorName: 'System',
      actorRole: 'system',
      action: 'Demo workspace initialized',
      module: 'System',
      details: `${products.length} products and ${users.length} user accounts were loaded for local use.`,
      level: 'success'
    }, 'audit-seed-1'),
    normalizeAuditEntry({
      id: 'audit-seed-2',
      createdAt: new Date(now - 22 * 3600000).toISOString(),
      actorName: 'Angela Cruz',
      actorRole: 'admin',
      action: 'Inventory report exported',
      module: 'Reports',
      details: 'Daily inventory and expiration reports were exported for review.',
      level: 'info'
    }, 'audit-seed-2'),
    normalizeAuditEntry({
      id: 'audit-seed-3',
      createdAt: new Date(now - 21 * 3600000).toISOString(),
      actorName: 'Marco Santos',
      actorRole: 'pharmacist',
      action: 'Low-stock reorder created',
      module: 'Inventory',
      details: 'Requested replenishment for fast-moving antibiotics and pain relievers.',
      level: 'warning'
    }, 'audit-seed-3'),
    normalizeAuditEntry({
      id: 'audit-seed-4',
      createdAt: new Date(now - 20 * 3600000).toISOString(),
      actorName: 'Leah Gomez',
      actorRole: 'staff',
      action: 'Point-of-sale login',
      module: 'Authentication',
      details: 'Logged in from the sales terminal for afternoon shift.',
      level: 'success'
    }, 'audit-seed-4')
  ];
}

function buildInventoryNotifications(products) {
  const notifications = [];
  const criticalItems = products
    .filter((item) => item.stock <= 8)
    .sort((a, b) => a.stock - b.stock)
    .slice(0, 3);
  const expiringItems = products
    .filter((item) => Math.ceil((new Date(item.expiration) - new Date()) / 86400000) <= 60)
    .sort((a, b) => new Date(a.expiration) - new Date(b.expiration))
    .slice(0, 2);

  criticalItems.forEach((item) => {
    notifications.push(normalizeNotification({
      id: `critical-${item.id}`,
      title: 'Critical stock alert',
      message: `${item.name} is down to ${item.stock} units and needs replenishment.`,
      level: 'danger'
    }, `critical-${item.id}`));
  });

  expiringItems.forEach((item) => {
    const daysToExpiry = Math.ceil((new Date(item.expiration) - new Date()) / 86400000);
    const expiryText = daysToExpiry < 0
      ? `Expired ${Math.abs(daysToExpiry)} day${Math.abs(daysToExpiry) === 1 ? '' : 's'} ago`
      : `${daysToExpiry} day${daysToExpiry === 1 ? '' : 's'} remaining`;

    notifications.push(normalizeNotification({
      id: `expiry-${item.id}`,
      title: daysToExpiry < 0 ? 'Expired item alert' : 'Expiration watch',
      message: `${item.name} ${daysToExpiry < 0 ? 'expired' : 'expires'} on ${item.expiration} (${expiryText}). Prioritize this batch.`,
      level: daysToExpiry < 0 ? 'danger' : 'warning'
    }, `expiry-${item.id}`));
  });

  return notifications;
}

function buildSalesReport(transactions) {
  const groupedTransactions = new Map();

  transactions.forEach((transaction) => {
    const dateKey = createDateKey(transaction.createdAt);
    const currentRow = groupedTransactions.get(dateKey) || {
      date: dateKey,
      transactions: 0,
      gross: 0,
      productTotals: {}
    };

    currentRow.transactions += 1;
    currentRow.gross += Number(transaction.total) || 0;
    transaction.items.forEach((item) => {
      currentRow.productTotals[item.name] = (currentRow.productTotals[item.name] || 0) + item.qty;
    });

    groupedTransactions.set(dateKey, currentRow);
  });

  return Array.from(groupedTransactions.values())
    .sort((left, right) => new Date(right.date) - new Date(left.date))
    .slice(0, 10)
    .map((row) => {
      const sortedProducts = Object.entries(row.productTotals)
        .sort((left, right) => right[1] - left[1]);
      const visibleProducts = sortedProducts.slice(0, 4);
      const extraCount = Math.max(sortedProducts.length - 4, 0);

      return {
        date: row.date,
        transactions: row.transactions,
        gross: row.gross,
        topProduct: sortedProducts[0]?.[0] || '-',
        productEntries: visibleProducts,
        productSummary: renderSalesProductBreakdown(visibleProducts, extraCount)
      };
    });
}

function createInitialState() {
  const seededProducts = (window.pharmacyData?.products || []).map((product, index) => normalizeProduct(product, index + 1));
  const seededUsers = createSeedUsers();
  return {
    products: seededProducts,
    notifications: buildInventoryNotifications(seededProducts),
    transactions: [],
    salesReport: [],
    prescriptionLog: [],
    users: seededUsers,
    auditTrail: createSeedAuditTrail(seededUsers, seededProducts)
  };
}

function loadDataStore() {
  const fallbackState = createInitialState();
  const rawState = localStorage.getItem(STORAGE_KEYS.appState);

  if (!rawState) {
    fallbackState.salesReport = buildSalesReport(fallbackState.transactions);
    localStorage.setItem(STORAGE_KEYS.appState, JSON.stringify(fallbackState));
    return fallbackState;
  }

  try {
    const parsedState = JSON.parse(rawState);
    const products = Array.isArray(parsedState.products) && parsedState.products.length
      ? parsedState.products.map((product, index) => normalizeProduct(product, index + 1))
      : fallbackState.products;
    const notifications = Array.isArray(parsedState.notifications) && parsedState.notifications.length
      ? parsedState.notifications.map((notification, index) => normalizeNotification(notification, `note-${index}`))
      : buildInventoryNotifications(products);
    const transactions = Array.isArray(parsedState.transactions)
      ? parsedState.transactions.map((transaction, index) => normalizeTransaction(transaction, `TXN-${index + 1}`))
      : [];
    const users = Array.isArray(parsedState.users) && parsedState.users.length
      ? parsedState.users.map((account, index) => normalizeUser(account, account.id || `user-${index + 1}`))
      : fallbackState.users;
    const auditTrail = Array.isArray(parsedState.auditTrail) && parsedState.auditTrail.length
      ? parsedState.auditTrail.map((entry, index) => normalizeAuditEntry(entry, entry.id || `audit-${index + 1}`))
      : fallbackState.auditTrail;
    const prescriptionLog = Array.isArray(parsedState.prescriptionLog)
      ? parsedState.prescriptionLog
      : [];

    return {
      products,
      notifications,
      transactions,
      salesReport: buildSalesReport(transactions),
      prescriptionLog,
      users,
      auditTrail
    };
  } catch (error) {
    fallbackState.salesReport = buildSalesReport(fallbackState.transactions);
    localStorage.setItem(STORAGE_KEYS.appState, JSON.stringify(fallbackState));
    return fallbackState;
  }
}

function saveDataStore() {
  dataStore.products = dataStore.products
    .map((product, index) => normalizeProduct(product, product.id || index + 1))
    .sort((left, right) => left.name.localeCompare(right.name));
  dataStore.transactions = dataStore.transactions
    .map((transaction, index) => normalizeTransaction(transaction, transaction.id || `TXN-${index + 1}`))
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
  dataStore.notifications = dataStore.notifications
    .map((notification, index) => normalizeNotification(notification, notification.id || `note-${index + 1}`))
    .slice(0, 20);
  dataStore.users = dataStore.users
    .map((account, index) => normalizeUser(account, account.id || `user-${index + 1}`))
    .sort((left, right) => left.name.localeCompare(right.name));
  dataStore.auditTrail = dataStore.auditTrail
    .map((entry, index) => normalizeAuditEntry(entry, entry.id || `audit-${index + 1}`))
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))
    .slice(0, 200);
  dataStore.salesReport = buildSalesReport(dataStore.transactions);

  localStorage.setItem(STORAGE_KEYS.appState, JSON.stringify({
    products: dataStore.products,
    notifications: dataStore.notifications,
    transactions: dataStore.transactions,
    prescriptionLog: dataStore.prescriptionLog,
    users: dataStore.users,
    auditTrail: dataStore.auditTrail
  }));
}

function resetActivityFeedsIfNeeded(store) {
  const appliedVersion = localStorage.getItem(STORAGE_KEYS.activityFeedResetVersion);
  if (appliedVersion === ACTIVITY_FEED_RESET_VERSION) return;

  const products = Array.isArray(store.products) && store.products.length
    ? store.products
    : createInitialState().products;
  const users = Array.isArray(store.users) && store.users.length
    ? store.users
    : createSeedUsers();

  store.notifications = buildInventoryNotifications(products);
  store.auditTrail = createSeedAuditTrail(users, products);
  localStorage.setItem(STORAGE_KEYS.activityFeedResetVersion, ACTIVITY_FEED_RESET_VERSION);
}

function resetMedicineInventoryIfNeeded(store) {
  const appliedVersion = localStorage.getItem(STORAGE_KEYS.inventoryResetVersion);
  if (appliedVersion === INVENTORY_RESET_VERSION) return;

  const seededProducts = (window.pharmacyData?.products || []).map((product, index) => normalizeProduct(product, index + 1));
  if (!seededProducts.length) return;

  store.products = seededProducts;
  store.notifications = buildInventoryNotifications(seededProducts);
  localStorage.setItem(STORAGE_KEYS.inventoryResetVersion, INVENTORY_RESET_VERSION);
}

function resetAuditLogIfNeeded(store) {
  const appliedVersion = localStorage.getItem('pharmacyAuditLogResetVersion');
  if (appliedVersion === AUDIT_LOG_RESET_VERSION) return;
  store.auditTrail = [];
  localStorage.setItem('pharmacyAuditLogResetVersion', AUDIT_LOG_RESET_VERSION);
}

function addNotification(title, message, level = 'info') {
  const createdAt = new Date().toISOString();
  dataStore.notifications = [
    normalizeNotification({ title, message, level, createdAt }, `note-${createdAt}`),
    ...dataStore.notifications.filter((notification) => notification.message !== message)
  ].slice(0, 20);
}

function getVisibleNotifications() {
  const source = Array.isArray(dataStore.notifications) ? dataStore.notifications : [];
  return (can(user.role, 'notificationsAll')
    ? source
    : source.filter((note) => /critical/i.test(note.title) || /critical/i.test(note.message))
  ).map((note, index) => normalizeNotification(note, `note-visible-${index}`));
}

function getNotificationLevelMeta(level) {
  if (level === 'danger') return { label: 'Critical', className: 'tone-danger', icon: 'bi-exclamation-triangle-fill' };
  if (level === 'warning') return { label: 'Warning', className: 'tone-warning', icon: 'bi-exclamation-circle-fill' };
  if (level === 'success') return { label: 'Resolved', className: 'tone-success', icon: 'bi-check-circle-fill' };
  return { label: 'Update', className: 'tone-info', icon: 'bi-info-circle-fill' };
}

function formatRoleLabel(role) {
  const value = String(role || '').trim();
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Unknown';
}

function formatDateTime(value, fallback = 'Never') {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function getStatusBadgeClass(status) {
  if (status === 'Active') return 'text-bg-success';
  if (status === 'Idle') return 'text-bg-warning';
  return 'text-bg-secondary';
}

function getAuditBadgeClass(level) {
  if (level === 'success') return 'text-bg-success';
  if (level === 'warning') return 'text-bg-warning';
  if (level === 'danger') return 'text-bg-danger';
  return 'text-bg-primary';
}

function getReportSeverityMeta(label) {
  if (label === 'Critical') {
    return {
      rowClassName: 'report-row-critical',
      badgeClassName: 'report-severity-badge report-severity-critical',
      marker: 'Critical'
    };
  }
  if (label === 'Low') {
    return {
      rowClassName: 'report-row-low',
      badgeClassName: 'report-severity-badge report-severity-low',
      marker: 'Low'
    };
  }
  return {
    rowClassName: '',
    badgeClassName: '',
    marker: ''
  };
}

function renderReportSeverityBadge(label, fallbackClassName = '') {
  const severity = getReportSeverityMeta(label);
  const className = severity.badgeClassName || `badge ${fallbackClassName} rounded-pill`;
  return `<span class="${className}">${escapeHtml(label)}</span>`;
}

function renderSalesProductBreakdown(entries = [], extraCount = 0) {
  if (!entries.length) return '<span class="text-muted">-</span>';
  const entryHtml = entries.map(([name, qty]) => `
    <span class="sales-report-pill">
      <span class="sales-report-pill-name">${escapeHtml(name)}</span>
      <span class="sales-report-pill-qty">x${qty}</span>
    </span>
  `).join('');
  const extraHtml = extraCount > 0
    ? `<span class="sales-report-pill sales-report-pill-more">+${extraCount} more</span>`
    : '';
  return `<div class="sales-report-pill-list">${entryHtml}${extraHtml}</div>`;
}

function resolveSessionUser() {
  const storedName = (localStorage.getItem('pharmacyUser') || '').trim();
  const storedRole = localStorage.getItem('pharmacyRole') || document.documentElement.dataset.role || 'admin';
  const sessionUserId = localStorage.getItem(STORAGE_KEYS.sessionUserId) || '';
  const normalizedLookup = storedName.toLowerCase();

  const managedUser = dataStore.users.find((account) => account.id === sessionUserId)
    || dataStore.users.find((account) => account.username.toLowerCase() === normalizedLookup)
    || dataStore.users.find((account) => account.email.toLowerCase() === normalizedLookup)
    || dataStore.users.find((account) => account.name.toLowerCase() === normalizedLookup);

  if (managedUser) {
    return {
      id: managedUser.id,
      name: managedUser.name,
      role: managedUser.role,
      status: managedUser.status
    };
  }

  return {
    id: sessionUserId,
    name: storedName || formatRoleLabel(storedRole),
    role: storedRole,
    status: 'Active'
  };
}

function getCurrentActor() {
  return {
    id: user.id || 'session-user',
    name: user.name || 'Demo User',
    role: user.role || 'admin'
  };
}

function recordAudit(action, {
  module = 'System',
  details = '',
  level = 'info',
  actorName,
  actorRole,
  actorId,
  createdAt
} = {}) {
  const actor = actorName ? {
    id: actorId || 'manual-entry',
    name: actorName,
    role: actorRole || 'system'
  } : getCurrentActor();
  const timestamp = createdAt || new Date().toISOString();

  dataStore.auditTrail = [
    normalizeAuditEntry({
      id: `audit-${timestamp}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: timestamp,
      actorName: actor.name,
      actorRole: actor.role,
      action,
      module,
      details,
      level
    }),
    ...dataStore.auditTrail
  ].slice(0, 200);
}

function getTodayTransactions() {
  const todayKey = createDateKey();
  return dataStore.transactions.filter((transaction) => createDateKey(transaction.createdAt) === todayKey);
}

function getTodaySalesSummary() {
  const transactions = getTodayTransactions();
  return {
    transactions: transactions.length,
    gross: transactions.reduce((sum, transaction) => sum + transaction.total, 0)
  };
}

function getTopSellingProduct(transactions = dataStore.transactions) {
  const counts = {};
  transactions.forEach((transaction) => {
    transaction.items.forEach((item) => {
      counts[item.name] = (counts[item.name] || 0) + item.qty;
    });
  });
  return Object.entries(counts).sort((left, right) => right[1] - left[1])[0]?.[0] || 'No sales yet';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPrintableDocument(title, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; }
    body {
      font-family: "Segoe UI", Arial, sans-serif;
      color: #1f2937;
      background: #ffffff;
      margin: 0;
      padding: 32px;
    }
    .document-shell {
      max-width: 920px;
      margin: 0 auto;
    }
    .document-header {
      border-bottom: 2px solid #e5e7eb;
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .document-header h1 {
      margin: 0 0 6px;
      font-size: 28px;
    }
    .document-header p {
      margin: 0;
      color: #6b7280;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin: 20px 0 28px;
    }
    .summary-card {
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      padding: 14px 16px;
      background: #f8fafc;
    }
    .summary-card span {
      display: block;
      color: #6b7280;
      font-size: 13px;
      margin-bottom: 4px;
    }
    .summary-card strong {
      font-size: 20px;
    }
    section {
      margin-top: 28px;
    }
    h2 {
      margin: 0 0 10px;
      font-size: 20px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
    }
    th, td {
      border: 1px solid #d1d5db;
      padding: 10px 12px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f3f4f6;
      font-size: 13px;
    }
    .report-severity-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      border: 1px solid transparent;
    }
    .report-severity-badge::before {
      content: "";
      width: 8px;
      height: 8px;
      border-radius: 999px;
      display: inline-block;
    }
    .report-severity-critical {
      background: #fee2e2;
      color: #b91c1c;
      border-color: #fecaca;
    }
    .report-severity-critical::before {
      background: #dc2626;
    }
    .report-severity-low {
      background: #fef3c7;
      color: #b45309;
      border-color: #fde68a;
    }
    .report-severity-low::before {
      background: #f59e0b;
    }
    .report-row-critical td {
      background: #fff5f5;
    }
    .report-row-low td {
      background: #fffaf0;
    }
    .sales-report-pill-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      max-width: 100%;
    }
    .sales-report-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 999px;
      background: #eef5fb;
      border: 1px solid #d7e6f3;
      color: #204764;
      font-size: 12px;
      font-weight: 600;
    }
    .sales-report-pill-qty {
      color: #0e679a;
      font-weight: 800;
    }
    .sales-report-pill-more {
      background: #f3f4f6;
      border-color: #e5e7eb;
      color: #6b7280;
    }
    .d-flex { display: flex; }
    .d-grid { display: grid; }
    .justify-content-between { justify-content: space-between; }
    .align-items-center { align-items: center; }
    .text-center { text-align: center; }
    .fw-bold { font-weight: 700; }
    .mb-0 { margin-bottom: 0; }
    .mb-1 { margin-bottom: 0.25rem; }
    .mb-3 { margin-bottom: 1rem; }
    .mt-2 { margin-top: 0.5rem; }
    .mt-3 { margin-top: 1rem; }
    .gap-2 { gap: 0.5rem; }
    .small { font-size: 0.875rem; }
    .alert {
      padding: 12px 14px;
      border-radius: 12px;
      margin-top: 12px;
      font-size: 0.92rem;
    }
    .alert-warning {
      background: #fef3c7;
      color: #92400e;
    }
    .alert-success {
      background: #dcfce7;
      color: #166534;
    }
    .receipt-wrapper {
      max-width: 420px;
      margin: 0 auto;
    }
    .muted {
      color: #6b7280;
    }
    .pill {
      display: inline-block;
      border: 1px solid #d1d5db;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 12px;
      margin-left: 6px;
    }
    @media print {
      body {
        padding: 0;
      }
    }
  </style>
</head>
<body>
  <div class="document-shell">
    ${bodyHtml}
  </div>
</body>
</html>`;
}

function openPrintDocument(title, bodyHtml) {
  const printWindow = window.open('', '_blank', 'noopener,noreferrer,width=980,height=720');
  if (!printWindow) {
    showToast('Allow pop-ups in your browser to print this document.', 'warning');
    return false;
  }

  printWindow.document.open();
  printWindow.document.write(buildPrintableDocument(title, bodyHtml));
  printWindow.document.close();
  printWindow.onload = () => {
    printWindow.focus();
    printWindow.print();
  };
  return true;
}

function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function getReportSections() {
  const salesRows = dataStore.salesReport.length
    ? dataStore.salesReport.map((row) => `<tr><td>${escapeHtml(row.date)}</td><td>${row.transactions}</td><td>${escapeHtml(peso(row.gross))}</td><td>${row.productSummary || escapeHtml(row.topProduct)}</td></tr>`).join('')
    : '<tr><td colspan="4" class="text-center text-muted py-4">No completed transactions yet.</td></tr>';

  const inventoryRows = dataStore.products.length
    ? dataStore.products.map((item) => {
        const status = getStatus(item);
        const severity = getReportSeverityMeta(status.label);
        return `<tr class="${severity.rowClassName}"><td>${escapeHtml(item.name)}</td><td>${item.stock}</td><td>${renderReportSeverityBadge(status.label, `${status.className} rounded-pill`)}</td><td>${escapeHtml(item.shelf)}</td></tr>`;
      }).join('')
    : '<tr><td colspan="4" class="text-center text-muted py-4">No products found.</td></tr>';

  const expirationRows = dataStore.products.length
    ? dataStore.products.map((item) => {
        const days = Math.ceil((new Date(item.expiration) - new Date()) / 86400000);
        const action = days <= 60 ? 'Prioritize dispensing / markdown review' : 'Continue monitoring';
        return `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.expiration)}</td><td>${days}</td><td>${escapeHtml(action)}</td></tr>`;
      }).join('')
    : '<tr><td colspan="4" class="text-center text-muted py-4">No products found.</td></tr>';

  const userRows = dataStore.users.length
    ? dataStore.users.map((account) => `
      <tr>
        <td><div class="fw-semibold">${escapeHtml(account.name)}</div><small class="text-muted">${escapeHtml(account.username)}</small></td>
        <td>${escapeHtml(account.email)}</td>
        <td><span class="badge text-bg-primary rounded-pill">${escapeHtml(formatRoleLabel(account.role))}</span></td>
        <td>${escapeHtml(account.shift)}</td>
        <td><span class="badge rounded-pill ${getStatusBadgeClass(account.status)}">${escapeHtml(account.status)}</span></td>
        <td>${escapeHtml(formatDateTime(account.lastLogin))}</td>
      </tr>
    `).join('')
    : '<tr><td colspan="6" class="text-center text-muted py-4">No user accounts found.</td></tr>';

  const auditRows = dataStore.auditTrail.length
    ? dataStore.auditTrail.map((entry) => {
      const severityLabel = entry.level === 'danger' ? 'Critical' : entry.level === 'warning' ? 'Low' : '';
      const severity = getReportSeverityMeta(severityLabel);
      return `
      <tr class="${severity.rowClassName}">
        <td>${escapeHtml(formatDateTime(entry.createdAt, 'Unknown'))}</td>
        <td><div class="fw-semibold">${escapeHtml(entry.actorName)}</div><small class="text-muted">${escapeHtml(formatRoleLabel(entry.actorRole))}</small></td>
        <td>${escapeHtml(entry.module)}</td>
        <td>${escapeHtml(entry.action)}</td>
        <td>${escapeHtml(entry.details || '-')}</td>
        <td>${severityLabel ? renderReportSeverityBadge(severityLabel) : `<span class="badge rounded-pill ${getAuditBadgeClass(entry.level)}">${escapeHtml(entry.level)}</span>`}</td>
      </tr>
    `;
    }).join('')
    : '<tr><td colspan="6" class="text-center text-muted py-4">No audit events recorded yet.</td></tr>';

  const reorderRows = renderSupplierGroupedReorderRows(dataStore.products);

  return [
    {
      key: 'sales',
      title: 'Sales Report',
      description: 'Recent completed transaction performance',
      filenameBase: 'pharmasys-sales-report',
      tableHeadHtml: '<tr><th>Date</th><th>Transactions</th><th>Gross Sales</th><th>Products Sold</th></tr>',
      tableBodyHtml: salesRows
    },
    {
      key: 'inventory',
      title: 'Inventory Report',
      description: 'Product availability and shelf placement',
      filenameBase: 'pharmasys-inventory-report',
      tableHeadHtml: '<tr><th>Product</th><th>Stock</th><th>Status</th><th>Shelf</th></tr>',
      tableBodyHtml: inventoryRows
    },
    {
      key: 'expiration',
      title: 'Expiration Report',
      description: 'Monitor soon-to-expire medicine batches',
      filenameBase: 'pharmasys-expiration-report',
      tableHeadHtml: '<tr><th>Product</th><th>Expiration Date</th><th>Days Remaining</th><th>Recommended Action</th></tr>',
      tableBodyHtml: expirationRows
    },
    {
      key: 'reorder',
      title: 'Reorder Report',
      description: 'Auto reorder list for low and out-of-stock products',
      filenameBase: 'pharmasys-reorder-report',
      tableHeadHtml: '<tr><th>Product</th><th>Stock</th><th>Status</th><th>Reorder Qty</th><th>Shelf</th></tr>',
      tableBodyHtml: reorderRows
    },
    {
      key: 'users',
      title: 'User Access Report',
      description: 'Managed account roles, schedules, and recent access activity',
      filenameBase: 'pharmasys-user-access-report',
      tableHeadHtml: '<tr><th>Name</th><th>Email</th><th>Role</th><th>Shift</th><th>Status</th><th>Last Login</th></tr>',
      tableBodyHtml: userRows
    },
    {
      key: 'audit',
      title: 'Audit Trail',
      description: 'Chronological record of logins, user changes, product edits, and sales activity',
      filenameBase: 'pharmasys-audit-trail-report',
      tableHeadHtml: '<tr><th>Timestamp</th><th>Actor</th><th>Module</th><th>Action</th><th>Details</th><th>Level</th></tr>',
      tableBodyHtml: auditRows
    }
  ];
}

function getNormalizedReportKeys(selectedKeys = []) {
  const allowedKeys = new Set(getReportSections().map((section) => section.key));
  return [...new Set((Array.isArray(selectedKeys) ? selectedKeys : []).filter((key) => allowedKeys.has(key)))];
}

function getSelectedReportSections(selectedKeys = []) {
  const normalizedKeys = getNormalizedReportKeys(selectedKeys);
  const allSections = getReportSections();
  if (!normalizedKeys.length) return [];
  return allSections.filter((section) => normalizedKeys.includes(section.key));
}

function getReportSelectionMeta(selectedKeys = []) {
  const selectedSections = getSelectedReportSections(selectedKeys);
  const allSections = getReportSections();

  if (!selectedSections.length) return null;

  if (selectedSections.length === allSections.length) {
    return {
      title: 'PharmaSys Reports',
      label: 'all selected reports',
      filenameBase: 'pharmasys-report'
    };
  }

  if (selectedSections.length === 1) {
    const [section] = selectedSections;
    return {
      title: `PharmaSys ${section.title}`,
      label: section.title.toLowerCase(),
      filenameBase: section.filenameBase
    };
  }

  return {
    title: 'PharmaSys Selected Reports',
    label: `${selectedSections.length} selected reports`,
    filenameBase: 'pharmasys-selected-reports'
  };
}

function getReportSummaryCards(scope = 'all') {
  const todaySummary = getTodaySalesSummary();
  const totalSales = getStats().totalSales;
  const lowStockCount = dataStore.products.filter((item) => item.stock <= 20).length;
  const expiringSoonCount = dataStore.products.filter((item) => Math.ceil((new Date(item.expiration) - new Date()) / 86400000) <= 60).length;
  const activeUsers = dataStore.users.filter((account) => account.status === 'Active').length;
  const inactiveUsers = dataStore.users.filter((account) => account.status === 'Inactive').length;
  const todaysAuditEvents = dataStore.auditTrail.filter((entry) => createDateKey(entry.createdAt) === createDateKey()).length;

  const summaries = {
    all: [
      { label: 'Today\'s Transactions', value: todaySummary.transactions },
      { label: 'Today\'s Sales', value: peso(todaySummary.gross) },
      { label: 'Total Sales', value: peso(totalSales) },
      { label: 'Low Stock Items', value: lowStockCount },
      { label: 'Expiring Soon', value: expiringSoonCount },
      { label: 'Active Users', value: activeUsers },
      { label: 'Audit Events', value: dataStore.auditTrail.length },
      { label: 'Top Product', value: getTopSellingProduct() }
    ],
    sales: [
      { label: 'Today\'s Transactions', value: todaySummary.transactions },
      { label: 'Today\'s Sales', value: peso(todaySummary.gross) },
      { label: 'Total Sales', value: peso(totalSales) },
      { label: 'Top Product', value: getTopSellingProduct() }
    ],
    inventory: [
      { label: 'Total Products', value: dataStore.products.length },
      { label: 'Low Stock Items', value: lowStockCount },
      { label: 'Expiring Soon', value: expiringSoonCount }
    ],
    expiration: [
      { label: 'Products Monitored', value: dataStore.products.length },
      { label: 'Expiring Soon', value: expiringSoonCount },
      { label: 'Expired Items', value: dataStore.products.filter((item) => getStatus(item).label === 'Expired').length }
    ],
    reorder: [
      { label: 'Items For Reorder', value: lowStockCount },
      { label: 'Out of Stock', value: dataStore.products.filter((item) => item.stock === 0).length },
      { label: 'Products Monitored', value: dataStore.products.length }
    ],
    users: [
      { label: 'Managed Users', value: dataStore.users.length },
      { label: 'Active Users', value: activeUsers },
      { label: 'Inactive Users', value: inactiveUsers }
    ],
    audit: [
      { label: 'Audit Events', value: dataStore.auditTrail.length },
      { label: 'Today\'s Events', value: todaysAuditEvents },
      { label: 'Latest Actor', value: dataStore.auditTrail[0]?.actorName || 'System' }
    ]
  };

  return summaries[scope] || summaries.all;
}

function buildReportBodyHtml(selectedKeys = []) {
  const selectedSections = getSelectedReportSections(selectedKeys);
  const scopeMeta = getReportSelectionMeta(selectedKeys);
  if (!scopeMeta || !selectedSections.length) return '';
  const generatedAt = new Date().toLocaleString();
  const summaryCards = selectedSections.length === 1
    ? getReportSummaryCards(selectedSections[0].key)
    : selectedSections.map((section) => ({ label: section.title, value: 'Included' }));

  const summaryGridHtml = `
    <div class="summary-grid">
      ${summaryCards.map((card) => `
        <div class="summary-card">
          <span>${escapeHtml(card.label)}</span>
          <strong>${escapeHtml(card.value)}</strong>
        </div>
      `).join('')}
    </div>`;

  const sectionsHtml = selectedSections.map((section) => `
    <section>
      <h2>${escapeHtml(section.title)}</h2>
      <p class="muted">${escapeHtml(section.description)}</p>
      <table>
        <thead>${section.tableHeadHtml}</thead>
        <tbody>${section.tableBodyHtml}</tbody>
      </table>
    </section>
  `).join('');

  return `
    <div class="document-header">
      <h1>${escapeHtml(scopeMeta.title)}</h1>
      <p>Generated on ${escapeHtml(generatedAt)}</p>
    </div>
    ${summaryGridHtml}
    ${sectionsHtml}`;
}

function buildReceiptBodyHtml() {
  const receiptContent = document.getElementById('receiptContent')?.innerHTML.trim();
  if (!receiptContent) return '';

  return `
    <div class="document-header receipt-wrapper">
      <h1>Transaction Receipt</h1>
      <p>Printable receipt generated from the current sale record.</p>
    </div>
    <div class="receipt-wrapper">
      ${receiptContent}
    </div>`;
}

function formatNegativePeso(value) {
  return `-${peso(Math.abs(Number(value) || 0))}`;
}

function calculateVatBreakdown(amount) {
  const grossAmount = Math.max(0, Number(amount) || 0);
  const vatRate = 0.12;
  const vatAmount = grossAmount * (vatRate / (1 + vatRate));
  const vatableSales = grossAmount - vatAmount;
  return {
    vatRate,
    vatAmount,
    vatableSales
  };
}

function renderReceiptHtml({
  receiptId,
  createdAt,
  items,
  subtotal,
  total,
  paymentMethod,
  payment,
  change,
  rxNote
}) {
  const { vatAmount, vatableSales } = calculateVatBreakdown(total);
  const itemRows = items.map((item) => `
        <div class="d-flex justify-content-between">
          <span>${item.name} (${item.type}) x${item.qty}</span>
          <span>${peso(item.price * item.qty)}</span>
        </div>`).join('');

  return `
      <div class="text-center mb-3">
        <h5 class="fw-bold mb-1">PharmaSys Pharmacy</h5>
        <p class="text-muted mb-0">Receipt ${receiptId} | ${new Date(createdAt).toLocaleString()}</p>
      </div>
      <div class="d-grid gap-2 mb-3">
        ${itemRows}
      </div>
      <hr>
      <div class="d-flex justify-content-between"><span>Subtotal</span><span>${peso(subtotal)}</span></div>
      <div class="d-flex justify-content-between"><span>VATable Sales</span><span>${peso(vatableSales)}</span></div>
      <div class="d-flex justify-content-between"><span>VAT (12%)</span><span>${peso(vatAmount)}</span></div>
      <div class="d-flex justify-content-between fw-bold"><span>Total Due</span><span>${peso(total)}</span></div>
      <div class="d-flex justify-content-between"><span>Payment Method</span><span>${paymentMethod.toUpperCase()}</span></div>
      ${paymentMethod === 'cash' ? `<div class="d-flex justify-content-between"><span>Cash Tendered</span><span>${peso(payment)}</span></div>
      <div class="d-flex justify-content-between"><span>Change</span><span>${peso(change)}</span></div>` : ''}
      ${rxNote || ''}
      <div class="alert alert-success border-0 rounded-4 mt-3 mb-0 text-center">Transaction completed successfully.</div>
    `;
}

function openTransactionReceipt(transaction) {
  const receiptContent = document.getElementById('receiptContent');
  const receiptModalElement = document.getElementById('receiptModal');
  if (!transaction || !receiptContent || !receiptModalElement) return;

  const rxItems = Array.isArray(transaction.items)
    ? transaction.items.filter((item) => item.type === 'RX')
    : [];

  receiptContent.innerHTML = renderReceiptHtml({
    receiptId: transaction.id,
    createdAt: transaction.createdAt,
    items: transaction.items || [],
    subtotal: transaction.subtotal || transaction.total || 0,
    total: transaction.total || 0,
    paymentMethod: transaction.paymentMethod || 'cash',
    payment: transaction.payment || transaction.total || 0,
    change: transaction.change || 0,
    rxNote: rxItems.length
      ? '<div class="alert alert-warning border-0 rounded-3 mt-2 mb-0 small"><i class="bi bi-exclamation-triangle me-1"></i>RX items dispensed - prescription verified.</div>'
      : ''
  });

  bootstrap.Modal.getOrCreateInstance(receiptModalElement).show();
}

const dataStore = loadDataStore();
resetMedicineInventoryIfNeeded(dataStore);
resetActivityFeedsIfNeeded(dataStore);
resetAuditLogIfNeeded(dataStore);
saveDataStore();
let cart = JSON.parse(localStorage.getItem(STORAGE_KEYS.cart) || '[]');

const user = resolveSessionUser();

const routes = {
  admin: 'admin.html',
  pharmacist: 'pharmacist.html',
  staff: 'staff.html'
};

const navByRole = {
  admin: [
    { href: 'admin.html', label: 'Dashboard', icon: 'bi-grid-1x2' },
    { href: 'products.html', label: 'Products', icon: 'bi-box-seam' },
    { href: 'inventory.html', label: 'Inventory', icon: 'bi-clipboard2-pulse' },
    { href: 'reports.html', label: 'Reports', icon: 'bi-graph-up-arrow' },
    { href: 'sales.html', label: 'Sales', icon: 'bi-cart3' }
  ],
  pharmacist: [
    { href: 'pharmacist.html', label: 'Dashboard', icon: 'bi-speedometer2' },
    { href: 'products.html', label: 'Products', icon: 'bi-capsule' },
    { href: 'inventory.html', label: 'Inventory', icon: 'bi-clipboard2-data' },
    { href: 'sales.html', label: 'Sales Access', icon: 'bi-bag-check' },
    { href: 'reports.html', label: 'Reports', icon: 'bi-journal-text' }
  ],
  staff: [
    { href: 'staff.html', label: 'Dashboard', icon: 'bi-house-door' },
    { href: 'sales.html', label: 'Sales POS', icon: 'bi-cart-check' },
    { href: 'products.html', label: 'Product Search', icon: 'bi-search' },
    { href: 'inventory.html', label: 'Stock View', icon: 'bi-box2-heart' }
  ]
};

function peso(value) {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value);
}

function compactPeso(value) {
  return new Intl.NumberFormat('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value) || 0);
}

function can(role, feature) {
  const rules = {
    'admin': ['liveDashboard', 'reorderManage', 'criticalAlerts', 'productsEdit', 'inventoryPerformance', 'export', 'manageProducts', 'openReports', 'salesFullTrend', 'notificationsAll'],
    'pharmacist': ['liveDashboard', 'reorderManage', 'criticalAlerts', 'productsStock', 'inventoryPerformance', 'salesView', 'notificationsAll'],
    'staff': ['liveDashboardLimited', 'reorderView', 'criticalOnly', 'productsView', 'salesView', 'notificationsCritical']
  };
  return (rules[role] || []).includes(feature);
}

function getStatus(product) {
  const expDate = new Date(product.expiration);
  const daysToExpiry = Math.ceil((expDate - new Date()) / (1000 * 60 * 60 * 24));
  if (daysToExpiry < 0) return { label: 'Expired', className: 'bg-dark text-white' };
  if (product.stock <= 8) return { label: 'Critical', className: 'bg-danger-subtle text-danger' };
  if (product.stock <= 20) return { label: 'Low stock', className: 'bg-warning-subtle text-warning' };
  if (daysToExpiry <= 60) return { label: 'Near expiry', className: 'bg-secondary-subtle text-secondary' };
  return { label: 'Normal', className: 'bg-success-subtle text-success' };
}

function getProductById(productId) {
  return dataStore.products.find((item) => item.id === Number(productId));
}

function adjustStock(productId, change, actionLabel) {
  const product = getProductById(productId);
  if (!product) return;

  const oldStock = product.stock;
  let newStock;
  if (!Number.isFinite(change) || change === -Infinity) {
    newStock = 0;
  } else {
    newStock = Math.max(0, product.stock + change);
  }

  product.stock = newStock;

  addNotification('Stock adjusted', `${product.name} stock changed from ${oldStock} to ${newStock} (${actionLabel}).`, 'info');
  recordAudit('Stock adjustment', {
    module: 'Inventory',
    details: `${product.name} stock changed from ${oldStock} to ${newStock} (${actionLabel}).`, 
    level: 'info',
    actorName: user?.name || 'System',
    actorRole: user?.role || 'admin',
    actorId: user?.id || ''
  });

  saveDataStore();
  renderInventory();
  renderAdmin();
  renderPharmacist();
  renderReports();
}

function getStats() {
  const lowStock = dataStore.products.filter((item) => item.stock <= 20).length;
  const expiring = dataStore.products.filter((item) => {
    const diff = Math.ceil((new Date(item.expiration) - new Date()) / (1000 * 60 * 60 * 24));
    return diff <= 90;
  }).length;
  const totalSales = dataStore.salesReport.reduce((sum, row) => sum + row.gross, 0);
  return {
    totalProducts: dataStore.products.length,
    lowStock,
    expiring,
    totalSales
  };
}

function showToast(message, theme = 'primary') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container position-fixed top-0 end-0 p-3';
    document.body.appendChild(container);
  }
  const wrapper = document.createElement('div');
  wrapper.className = `toast align-items-center text-bg-${theme} border-0`;
  wrapper.role = 'alert';
  wrapper.innerHTML = `<div class="d-flex"><div class="toast-body">${message}</div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>`;
  container.appendChild(wrapper);
  const toast = new bootstrap.Toast(wrapper, { delay: 2500 });
  toast.show();
  wrapper.addEventListener('hidden.bs.toast', () => wrapper.remove());
}

function renderShell() {
  const shellHost = document.getElementById('appShell');
  if (!shellHost) return;
  const role = user.role;
  const visibleNotifications = getVisibleNotifications();
  const notificationCount = visibleNotifications.length;
  document.documentElement.dataset.role = role;
  localStorage.setItem('pharmacyRole', role);
  const currentPage = window.location.pathname.split('/').pop();
  const name = user.name || localStorage.getItem('pharmacyUser') || role.charAt(0).toUpperCase() + role.slice(1);
  const items = navByRole[role] || navByRole.admin;
  const criticalCount = visibleNotifications.filter((note) => note.level === 'danger').length;
  const warningCount = visibleNotifications.filter((note) => note.level === 'warning').length;
  const infoCount = Math.max(0, notificationCount - criticalCount - warningCount);

  shellHost.innerHTML = `
    <aside class="sidebar" id="sidebar">
      <div class="brand-block">
        <div>
          <div class="brand-logo-frame">
            <img class="brand-logo-image" src="assets/images/profile.jpg" alt="Profile logo">
          </div>
        </div>
      </div>
      <div class="nav-section-label mb-3">Navigation</div>
      <nav class="d-grid gap-2">
        ${items.map((item) => `<a class="nav-link-custom ${currentPage === item.href ? 'active' : ''}" href="${item.href}"><i class="bi ${item.icon}"></i><span>${item.label}</span></a>`).join('')}
      </nav>
    </aside>
    <header class="topbar">
      <div class="topbar-inner d-flex flex-wrap gap-3 justify-content-between align-items-center">
        <div class="d-flex align-items-center gap-3">
          <button class="btn btn-light rounded-circle" id="toggleSidebar"><i class="bi bi-list"></i></button>
          <div>
            <div class="nav-section-label">Live Dashboard</div>
            <h6 class="fw-bold mb-0">${role.charAt(0).toUpperCase() + role.slice(1)} View</h6>
          </div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2 gap-lg-3">
          <div class="notification-menu" id="notificationMenu">
            <button class="search-pill notification-trigger" id="notificationToggleBtn" type="button" aria-expanded="false">
              <i class="bi bi-bell me-2"></i>
              <span class="notification-trigger-text">${notificationCount} notification${notificationCount === 1 ? '' : 's'}</span>
              <span class="notification-badge">${notificationCount}</span>
            </button>
            <div class="notification-popover" id="notificationPopover" hidden>
              <div class="notification-popover-header">
                <div>
                  <div class="nav-section-label mb-1">Notification Center</div>
                  <h6 class="fw-bold mb-0">Live system summary</h6>
                </div>
                <span class="notification-popover-count">${notificationCount}</span>
              </div>
              <div class="notification-summary-row">
                <span class="notification-summary-chip tone-danger"><i class="bi bi-exclamation-triangle me-1"></i>${criticalCount} Critical</span>
                <span class="notification-summary-chip tone-warning"><i class="bi bi-exclamation-circle me-1"></i>${warningCount} Warning</span>
                <span class="notification-summary-chip tone-info"><i class="bi bi-info-circle me-1"></i>${infoCount} Updates</span>
              </div>
              <div class="notification-popover-list">
                ${visibleNotifications.slice(0, 6).map((note) => {
                  const meta = getNotificationLevelMeta(note.level);
                  return `
                    <div class="notification-popover-item ${meta.className}">
                      <div class="notification-popover-icon"><i class="bi ${meta.icon}"></i></div>
                      <div class="notification-popover-content">
                        <div class="d-flex justify-content-between align-items-start gap-3">
                          <h6 class="fw-semibold mb-1">${note.title}</h6>
                          <span class="notification-level-pill ${meta.className}">${meta.label}</span>
                        </div>
                        <p class="mb-1">${note.message}</p>
                        <small>${note.time || formatRelativeTime(note.createdAt)}</small>
                      </div>
                    </div>
                  `;
                }).join('') || '<div class="notification-empty-state">No notifications yet.</div>'}
              </div>
            </div>
          </div>
          <div class="d-flex align-items-center gap-2">
            <div class="avatar-chip">${name.slice(0, 1).toUpperCase()}</div>
            <div>
              <div class="fw-semibold">${name}</div>
              <small class="text-muted text-capitalize">${role}</small>
            </div>
          </div>
          <a href="index.html" class="btn btn-outline-secondary rounded-pill" id="logoutLink"><i class="bi bi-box-arrow-right me-2"></i>Logout</a>
        </div>
      </div>
    </header>
  `;

  document.getElementById('toggleSidebar')?.addEventListener('click', () => {
    if (window.innerWidth < 992) {
      document.getElementById('sidebar')?.classList.toggle('show');
    } else {
      document.body.classList.toggle('shell-collapsed');
      document.getElementById('sidebar')?.classList.toggle('collapsed');
    }
  });

  document.getElementById('logoutLink')?.addEventListener('click', () => {
    recordAudit('User logout', {
      module: 'Authentication',
      details: `${name} signed out of the dashboard.`,
      level: 'info'
    });
    saveDataStore();
    localStorage.removeItem(STORAGE_KEYS.sessionUserId);
    localStorage.removeItem('pharmacyUser');
    localStorage.removeItem('pharmacyRole');
  });

  const notificationMenu = document.getElementById('notificationMenu');
  const notificationToggleBtn = document.getElementById('notificationToggleBtn');
  const notificationPopover = document.getElementById('notificationPopover');

  if (notificationMenu && notificationToggleBtn && notificationPopover) {
    notificationToggleBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      const isOpen = !notificationPopover.hasAttribute('hidden');
      if (isOpen) {
        notificationPopover.setAttribute('hidden', '');
        notificationToggleBtn.setAttribute('aria-expanded', 'false');
      } else {
        notificationPopover.removeAttribute('hidden');
        notificationToggleBtn.setAttribute('aria-expanded', 'true');
      }
    });

    notificationPopover.addEventListener('click', (event) => event.stopPropagation());
    document.addEventListener('click', (event) => {
      if (!notificationMenu.contains(event.target)) {
        notificationPopover.setAttribute('hidden', '');
        notificationToggleBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }
}

function renderLiveDashboardStats(hostId) {
  const host = document.getElementById(hostId);
  if (!host) return;

  if (user.role === 'staff') {
    const getStock = (name) => dataStore.products.find((p) => p.name.toLowerCase() === name.toLowerCase())?.stock || 0;
    renderStatCards(hostId, [
      { label: 'Amoxicillin Stock', value: getStock('Amoxicillin 500mg'), icon: 'bi-capsule', bg: 'rgba(37,99,235,0.12)', color: '#2563eb', note: 'Staff limited view' },
      { label: 'Ibuprofen Stock', value: getStock('Ibuprofen 200mg'), icon: 'bi-droplet', bg: 'rgba(22,163,74,0.14)', color: '#15803d', note: 'Staff limited view' },
      { label: 'Cetirizine Stock', value: getStock('Cetirizine 10mg'), icon: 'bi-gear', bg: 'rgba(245,158,11,0.14)', color: '#d97706', note: 'Staff limited view' },
      { label: 'Total Sales', value: peso(getStats().totalSales), icon: 'bi-cash-stack', bg: 'rgba(99,102,241,0.14)', color: '#4f46e5', note: 'Key staff reporting figure' }
    ]);
    return;
  }

  const stats = getStats();
  renderStatCards(hostId, [
    { label: 'Total Products', value: stats.totalProducts, icon: 'bi-box-seam', bg: 'rgba(37,99,235,0.12)', iconBg: 'rgba(37,99,235,0.22)', color: '#2563eb', note: 'Full inventory coverage' },
    { label: 'Low Stock', value: stats.lowStock, icon: 'bi-exclamation-triangle', bg: 'rgba(245,158,11,0.14)', iconBg: 'rgba(245,158,11,0.24)', color: '#d97706', note: 'Careful reorder tracking' },
    { label: 'Total Sales', value: peso(stats.totalSales), icon: 'bi-cash-stack', bg: 'rgba(22,163,74,0.14)', iconBg: 'rgba(22,163,74,0.24)', color: '#15803d', note: 'Revenue summary' },
    { label: 'Expiring Products', value: stats.expiring, icon: 'bi-clock-history', bg: 'rgba(100,116,139,0.14)', iconBg: 'rgba(100,116,139,0.22)', color: '#475569', note: 'Expiry risk items' }
  ]);
}

function renderStatCards(hostId, cards) {
  const host = document.getElementById(hostId);
  if (!host) return;
  host.innerHTML = cards.map((card) => `
    <div class="col-md-6 col-xl-3">
      <div class="card stat-card border-0 shadow-sm h-100">
        <div class="card-body p-4">
          <div class="d-flex justify-content-between align-items-start mb-4">
            <div>
              <p class="text-muted mb-2 fs-6">${card.label}</p>
              <h2 class="fw-bold mb-0">${card.value}</h2>
            </div>
            <div class="stat-icon" style="background:${card.iconBg || card.bg}; color:${card.color};"><i class="bi ${card.icon} fs-2"></i></div>
          </div>
          <p class="text-muted mb-0 fs-7">${card.note}</p>
        </div>
      </div>
    </div>
  `).join('');
}

function renderRecentAuditPreview() {
  const host = document.getElementById('recentAuditList');
  if (!host) return;

  const entries = dataStore.auditTrail.slice(0, 6);
  host.innerHTML = entries.length ? entries.map((entry) => `
    <div class="timeline-item">
      <div class="d-flex justify-content-between align-items-start gap-3">
        <div>
          <h6 class="fw-semibold mb-1">${escapeHtml(entry.action)}</h6>
          <p class="text-muted mb-1 small">${escapeHtml(entry.actorName)} | ${escapeHtml(entry.module)}</p>
          <p class="text-muted mb-1 small">${escapeHtml(entry.details || 'No additional details recorded.')}</p>
        </div>
        <span class="badge rounded-pill ${getAuditBadgeClass(entry.level)}">${escapeHtml(formatRoleLabel(entry.actorRole))}</span>
      </div>
      <small class="text-muted">${escapeHtml(formatDateTime(entry.createdAt, 'Unknown'))}</small>
    </div>
  `).join('') : '<div class="text-muted small">No audit activity recorded yet.</div>';
}

function renderUserManagement() {
  const table = document.getElementById('userManagementTable');
  const form = document.getElementById('userForm');
  const modalElement = document.getElementById('userModal');
  const openButton = document.getElementById('openUserModalBtn');
  const modalTitle = document.getElementById('userModalTitle');
  const modalCaption = document.getElementById('userModalCaption');
  const saveButton = document.getElementById('saveUserBtn');
  const modal = modalElement ? bootstrap.Modal.getOrCreateInstance(modalElement) : null;

  if (!table || !form) return;

  const canManageUsers = user.role === 'admin';
  openButton?.classList.toggle('d-none', !canManageUsers);

  const fields = {
    id: document.getElementById('userIdInput'),
    name: document.getElementById('userNameInput'),
    username: document.getElementById('userUsernameInput'),
    email: document.getElementById('userEmailInput'),
    role: document.getElementById('userRoleInput')
  };

  let editingUserId = null;

  const resetForm = () => {
    form.reset();
    editingUserId = null;
    if (fields.id) fields.id.value = '';
    if (fields.role) fields.role.value = 'staff';
  };

  const updateModalCopy = () => {
    if (editingUserId) {
      if (modalTitle) modalTitle.textContent = 'Edit user';
      if (modalCaption) modalCaption.textContent = 'Update role access for this account.';
      if (saveButton) saveButton.textContent = 'Save Changes';
      return;
    }

    if (modalTitle) modalTitle.textContent = 'Add user';
    if (modalCaption) modalCaption.textContent = 'Create a new account for this local demo workspace.';
    if (saveButton) saveButton.textContent = 'Create User';
  };

  const fillForm = (account) => {
    if (!account) return;
    editingUserId = account.id;
    if (fields.id) fields.id.value = account.id;
    if (fields.name) fields.name.value = account.name;
    if (fields.username) fields.username.value = account.username;
    if (fields.email) fields.email.value = account.email;
    if (fields.role) fields.role.value = account.role;
  };

  const validateForm = () => {
    const payload = normalizeUser({
      id: fields.id?.value || `user-${Date.now()}`,
      name: fields.name?.value,
      username: fields.username?.value,
      email: fields.email?.value,
      role: fields.role?.value
    }, fields.id?.value || `user-${Date.now()}`);

    if (!payload.name) return { error: 'User name is required.' };
    if (!payload.username) return { error: 'Username is required.' };
    if (!payload.email) return { error: 'Email is required.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) return { error: 'Enter a valid email address.' };
    if (!payload.shift) return { error: 'Shift schedule is required.' };
    if (!USER_ROLES.includes(payload.role)) return { error: 'Choose a valid role.' };
    if (!USER_STATUSES.includes(payload.status)) return { error: 'Choose a valid account status.' };

    const duplicateUsername = dataStore.users.some((account) =>
      account.username.toLowerCase() === payload.username.toLowerCase() && account.id !== editingUserId
    );
    if (duplicateUsername) return { error: 'That username already exists.' };

    const duplicateEmail = dataStore.users.some((account) =>
      account.email.toLowerCase() === payload.email.toLowerCase() && account.id !== editingUserId
    );
    if (duplicateEmail) return { error: 'That email address already exists.' };

    return { account: payload };
  };

  const drawRows = () => {
    const rows = dataStore.users.length ? dataStore.users.map((account) => `
      <tr>
        <td>
          <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
            <div class="fw-semibold">${escapeHtml(account.name)}</div>
            <span class="badge text-bg-primary rounded-pill">${escapeHtml(formatRoleLabel(account.role))}</span>
          </div>
        </td>
        <td>
          ${account.lastLogin
            ? `<div>${escapeHtml(formatDateTime(account.lastLogin))}</div><small class="text-muted">${escapeHtml(formatRelativeTime(account.lastLogin))}</small>`
            : '<span class="text-muted">Never</span>'}
        </td>
        <td>
          <div class="dropdown">
            ${canManageUsers
              ? `<button class="btn btn-light btn-sm dropdown-toggle user-action-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                   Options
                 </button>
                 <ul class="dropdown-menu dropdown-menu-end">
                   <li class="dropdown-header text-wrap text-muted">
                     <div class="fw-semibold">Email</div>
                     <small>${escapeHtml(account.email)}</small>
                   </li>
                   <li><hr class="dropdown-divider"></li>
                   <li><button class="dropdown-item edit-user" data-id="${escapeHtml(account.id)}" type="button"><i class="bi bi-pencil-square me-2"></i>Edit User</button></li>
                   <li><button class="dropdown-item reset-user-password" data-id="${escapeHtml(account.id)}" type="button"><i class="bi bi-key me-2"></i>Reset Password</button></li>
                   <li><hr class="dropdown-divider"></li>
                   <li>
                     <button class="dropdown-item ${account.status === 'Inactive' ? 'text-success' : 'text-warning'} toggle-user" data-id="${escapeHtml(account.id)}" type="button">
                       <i class="bi ${account.status === 'Inactive' ? 'bi-check-circle' : 'bi-pause-circle'} me-2"></i>${account.status === 'Inactive' ? 'Activate User' : 'Deactivate User'}
                     </button>
                   </li>
                   <li>
                     <button class="dropdown-item text-danger delete-user" data-id="${escapeHtml(account.id)}" type="button">
                       <i class="bi bi-trash me-2"></i>Delete User
                     </button>
                   </li>
                 </ul>`
              : '<button class="btn btn-outline-secondary btn-sm" disabled>View Only</button>'}
          </div>
        </td>
      </tr>
    `).join('') : '<tr><td colspan="3" class="text-center text-muted py-4">No users found.</td></tr>';

    table.innerHTML = `
      <thead>
        <tr>
          <th>User</th>
          <th>Last Login</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    `;
  };

  if (!form.dataset.userManagementBound) {
    openButton?.addEventListener('click', () => {
      if (!canManageUsers) return;
      resetForm();
      updateModalCopy();
      modal?.show();
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!canManageUsers) {
        showToast('Only admins can manage user accounts.', 'danger');
        return;
      }
      const { account, error } = validateForm();
      if (error) {
        showToast(error, 'danger');
        return;
      }

      if (editingUserId) {
        const existingAccount = dataStore.users.find((item) => item.id === editingUserId);
        if (!existingAccount) {
          showToast('The selected user could not be found.', 'danger');
          return;
        }

        const updatedAccount = {
          ...existingAccount,
          ...account,
          id: editingUserId,
          lastLogin: existingAccount.lastLogin
        };

        dataStore.users = dataStore.users.map((item) => item.id === editingUserId ? updatedAccount : item);
        addNotification('User updated', `${updatedAccount.name} account details were updated.`, 'info');
        recordAudit('User updated', {
          module: 'User Management',
          details: `${updatedAccount.name} was updated to ${formatRoleLabel(updatedAccount.role)} with ${updatedAccount.status.toLowerCase()} access.`,
          level: 'info'
        });

        if (updatedAccount.id === user.id) {
          user.name = updatedAccount.name;
          user.role = updatedAccount.role;
          user.status = updatedAccount.status;
          localStorage.setItem('pharmacyUser', updatedAccount.name);
          localStorage.setItem('pharmacyRole', updatedAccount.role);
        }

        showToast('User updated successfully.', 'success');
      } else {
        const newAccount = {
          ...account,
          id: `user-${Date.now()}`,
          createdAt: new Date().toISOString(),
          lastLogin: ''
        };

        dataStore.users = [...dataStore.users, newAccount];
        addNotification('User added', `${newAccount.name} was added to user management.`, 'success');
        recordAudit('User created', {
          module: 'User Management',
          details: `${newAccount.name} was added as ${formatRoleLabel(newAccount.role)} with ${newAccount.status.toLowerCase()} access.`,
          level: 'success'
        });
        showToast('User added successfully.', 'success');
      }

      saveDataStore();
      modal?.hide();
      renderAdmin();
    });

    table.addEventListener('click', (event) => {
      const editButton = event.target.closest('.edit-user');
      if (editButton) {
        if (!canManageUsers) return;
        const account = dataStore.users.find((item) => item.id === editButton.dataset.id);
        if (!account) return;
        fillForm(account);
        updateModalCopy();
        modal?.show();
        return;
      }

      const resetPasswordButton = event.target.closest('.reset-user-password');
      if (resetPasswordButton) {
        if (!canManageUsers) return;
        const account = dataStore.users.find((item) => item.id === resetPasswordButton.dataset.id);
        if (!account) return;

        const tempPassword = createTemporaryPassword();
        addNotification('Password reset completed', `${account.name} received a temporary sign-in password.`, 'warning');
        recordAudit('Password reset completed', {
          module: 'User Management',
          details: `${account.name} had their password reset by ${user.name}. Temporary password issued: ${tempPassword}`,
          level: 'warning'
        });
        saveDataStore();
        showToast(`Temporary password for ${account.name}: ${tempPassword}`, 'warning');
        return;
      }

      const toggleButton = event.target.closest('.toggle-user');
      if (toggleButton) {
        if (!canManageUsers) return;

        const account = dataStore.users.find((item) => item.id === toggleButton.dataset.id);
        if (!account) return;

        const nextStatus = account.status === 'Inactive' ? 'Active' : 'Inactive';
        if (account.id === user.id && nextStatus === 'Inactive') {
          showToast('You cannot deactivate the account you are currently using.', 'warning');
          return;
        }

        dataStore.users = dataStore.users.map((item) => item.id === account.id ? {
          ...item,
          status: nextStatus
        } : item);

        addNotification('User status changed', `${account.name} was marked ${nextStatus.toLowerCase()}.`, nextStatus === 'Inactive' ? 'warning' : 'success');
        recordAudit('User status changed', {
          module: 'User Management',
          details: `${account.name} was marked ${nextStatus.toLowerCase()}.`,
          level: nextStatus === 'Inactive' ? 'warning' : 'success'
        });
        saveDataStore();
        renderAdmin();
        showToast(`User ${nextStatus.toLowerCase()} successfully.`, nextStatus === 'Inactive' ? 'warning' : 'success');
        return;
      }

      const deleteButton = event.target.closest('.delete-user');
      if (!deleteButton) return;
      if (!canManageUsers) return;

      const account = dataStore.users.find((item) => item.id === deleteButton.dataset.id);
      if (!account) return;
      if (account.id === user.id) {
        showToast('You cannot delete the account you are currently using.', 'warning');
        return;
      }
      if (!window.confirm(`Delete ${account.name} from user management?`)) return;

      dataStore.users = dataStore.users.filter((item) => item.id !== account.id);
      addNotification('User deleted', `${account.name} was removed from user management.`, 'warning');
      recordAudit('User deleted', {
        module: 'User Management',
        details: `${account.name} was removed from the system.`,
        level: 'warning'
      });
      saveDataStore();
      renderAdmin();
      showToast('User deleted successfully.', 'warning');
    });

    modalElement?.addEventListener('hidden.bs.modal', () => {
      resetForm();
      updateModalCopy();
    });

    form.dataset.userManagementBound = 'true';
  }

  updateModalCopy();
  drawRows();
}

function renderAdmin() {
  renderLiveDashboardStats('statCards');
  const todaySummary = getTodaySalesSummary();
  const lowStockCount = dataStore.products.filter((item) => item.stock <= 20).length;
  const expiringSoonCount = dataStore.products.filter((item) => Math.ceil((new Date(item.expiration) - new Date()) / 86400000) <= 60).length;

  const adminRevenueValue = document.getElementById('adminRevenueValue');
  if (adminRevenueValue) adminRevenueValue.textContent = peso(getStats().totalSales);

  const adminRevenueMeta = document.getElementById('adminRevenueMeta');
  if (adminRevenueMeta) adminRevenueMeta.innerHTML = `<i class="bi bi-arrow-up-right"></i> Top seller: ${getTopSellingProduct()}`;

  const quickSalesText = document.getElementById('quickSalesText');
  if (quickSalesText) quickSalesText.textContent = `${todaySummary.transactions} transaction${todaySummary.transactions === 1 ? '' : 's'} processed today`;

  const quickSalesValue = document.getElementById('quickSalesValue');
  if (quickSalesValue) quickSalesValue.textContent = peso(todaySummary.gross);

  const quickInventoryText = document.getElementById('quickInventoryText');
  if (quickInventoryText) quickInventoryText.textContent = `${lowStockCount} item${lowStockCount === 1 ? '' : 's'} below threshold`;

  const quickInventoryBadge = document.getElementById('quickInventoryBadge');
  if (quickInventoryBadge) {
    quickInventoryBadge.textContent = lowStockCount ? 'Watch' : 'Stable';
    quickInventoryBadge.className = `badge rounded-pill ${lowStockCount ? 'text-bg-warning' : 'text-bg-success'}`;
  }

  const quickExpiryText = document.getElementById('quickExpiryText');
  if (quickExpiryText) quickExpiryText.textContent = `${expiringSoonCount} product${expiringSoonCount === 1 ? '' : 's'} expire within 60 days`;

  const quickExpiryBadge = document.getElementById('quickExpiryBadge');
  if (quickExpiryBadge) {
    quickExpiryBadge.textContent = expiringSoonCount ? 'Urgent' : 'Clear';
    quickExpiryBadge.className = `badge rounded-pill ${expiringSoonCount ? 'text-bg-dark' : 'text-bg-success'}`;
  }

  const reorderList = document.getElementById('reorderList');
  if (reorderList) {
    const reorderProducts = user.role === 'staff'
      ? dataStore.products.filter((item) => item.stock <= 8)
      : dataStore.products.filter((item) => item.stock <= 28);
    reorderList.innerHTML = renderSupplierGroupedReorderCards(reorderProducts, 'No reorder alerts right now.');
  }

  const notifications = document.getElementById('notificationList');
  if (notifications) {
    const visibleNotes = can(user.role, 'notificationsAll')
      ? dataStore.notifications
      : dataStore.notifications.filter((note) => /critical/i.test(note.title) || /critical/i.test(note.message));
    notifications.innerHTML = visibleNotes.length ? visibleNotes.map((note) => `
      <div class="timeline-item">
        <h6 class="fw-semibold mb-1">${note.title}</h6>
        <p class="text-muted mb-1 small">${note.message}</p>
        <small class="text-muted">${note.time || formatRelativeTime(note.createdAt)}</small>
      </div>
    `).join('') : '<div class="text-muted small">No notifications yet.</div>';
  }

  renderUserManagement();
  renderRecentAuditPreview();

  const ctx = document.getElementById('inventoryChart');
  if (ctx && window.Chart) {
    const normal = dataStore.products.filter((item) => getStatus(item).label === 'Normal').length;
    const low = dataStore.products.filter((item) => getStatus(item).label === 'Low').length;
    const critical = dataStore.products.filter((item) => getStatus(item).label === 'Critical').length;
    const expiring = dataStore.products.filter((item) => getStatus(item).label === 'Expiring Soon').length;
    ctx._chartInstance?.destroy?.();
    ctx._chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Normal', 'Low', 'Critical', 'Expiring Soon'],
        datasets: [{
          label: 'Products',
          data: [normal, low, critical, expiring],
          borderRadius: 999,
          backgroundColor: ['#16a34a', '#f59e0b', '#dc2626', '#64748b']
        }]
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
      }
    });
  }
}

function renderPharmacist() {
  renderLiveDashboardStats('pharmacistStats');

  const lowItems = dataStore.products.filter((item) => item.stock <= 20).length;
  const criticalItems = dataStore.products.filter((item) => item.stock <= 8).length;
  const expiringItems = dataStore.products.filter((item) => {
    const days = Math.ceil((new Date(item.expiration) - new Date()) / 86400000);
    return days <= 90;
  }).length;
  renderStatCards('pharmacistStats', [
    { label: 'Products Monitored', value: dataStore.products.length, icon: 'bi-eye', bg: 'rgba(37,99,235,0.12)', color: '#2563eb', note: 'Catalog items under review today' },
    { label: 'Low Stock', value: lowItems, icon: 'bi-clipboard2-x', bg: 'rgba(245,158,11,0.14)', color: '#d97706', note: 'Items below pharmacist threshold' },
    { label: 'Critical Items', value: criticalItems, icon: 'bi-exclamation-octagon', bg: 'rgba(220,38,38,0.12)', color: '#dc2626', note: 'Immediate replenishment needed' },
    { label: 'Expiring Soon', value: expiringItems, icon: 'bi-hourglass-split', bg: 'rgba(100,116,139,0.14)', color: '#475569', note: 'Batches needing review' }
  ]);

  const table = document.getElementById('expiryTable');
  if (table) {
    const rows = dataStore.products
      .filter((item) => Math.ceil((new Date(item.expiration) - new Date()) / 86400000) <= 240)
      .sort((a, b) => new Date(a.expiration) - new Date(b.expiration))
      .map((item) => {
        const days = Math.ceil((new Date(item.expiration) - new Date()) / 86400000);
        return `<tr><td>${item.name}</td><td>${item.expiration}</td><td>${days} days</td><td>${item.stock}</td><td><span class="badge ${getStatus(item).className} rounded-pill">${getStatus(item).label}</span></td></tr>`;
      }).join('');
    table.innerHTML = `<thead><tr><th>Product</th><th>Expiration</th><th>Remaining</th><th>Stock</th><th>Status</th></tr></thead><tbody>${rows}</tbody>`;
  }

  const queueHost = document.getElementById('pharmacistQueue');
  if (queueHost) {
    const queueItems = dataStore.products
      .filter((item) => item.stock <= 20 || getStatus(item).label === 'Expiring Soon')
      .sort((left, right) => left.stock - right.stock)
      .slice(0, 2);

    queueHost.innerHTML = `
      <div class="queue-card mb-3">
        <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
          <div>
            <h6 class="fw-semibold mb-1">Reorder Workflow</h6>
            <p class="text-muted mb-0">Manage items from the shared inventory list that need restocking.</p>
          </div>
          <button id="createReorderBtn" class="btn btn-success btn-sm rounded-pill">Save Reorder List</button>
        </div>
      </div>
      ${queueItems.map((item) => `
        <div class="queue-card mb-3">
          <div class="d-flex justify-content-between align-items-start gap-3">
            <div>
              <h6 class="fw-semibold mb-1">${item.name}</h6>
              <p class="text-muted mb-0">Shared stock item on shelf ${item.shelf} with ${item.stock} unit${item.stock === 1 ? '' : 's'} remaining.</p>
            </div>
            <span class="badge ${getStatus(item).className} rounded-pill">${getStatus(item).label}</span>
          </div>
        </div>
      `).join('') || '<div class="queue-card mb-3"><p class="text-muted mb-0">No queue items need pharmacist review right now.</p></div>'}
    `;
  }
}

function renderStaff() {
  renderLiveDashboardStats('staffStats');
  const grid = document.getElementById('quickProductGrid');
  if (grid) {
    grid.innerHTML = dataStore.products.map((item) => `
      <div class="col-md-6">
        <div class="quick-product-card h-100">
          <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
            <div>
              <h6 class="fw-semibold mb-1">${item.name}</h6>
              <small class="text-muted">${item.barcode}</small>
            </div>
            <span class="badge ${getStatus(item).className} rounded-pill">${item.stock} in stock</span>
          </div>
          <div class="d-flex justify-content-between align-items-center">
            <strong>${peso(item.price)}</strong>
            <a href="sales.html" class="btn btn-outline-primary btn-sm rounded-pill">Add to POS</a>
          </div>
        </div>
      </div>`).join('');
  }

  const receiptPreview = document.getElementById('staffReceiptPreview');
  if (receiptPreview) {
    const previewItems = dataStore.products
      .slice()
      .sort((left, right) => left.price - right.price)
      .slice(0, 2)
      .map((item, index) => ({
        name: item.name,
        qty: index === 0 ? 2 : 1,
        total: item.price * (index === 0 ? 2 : 1)
      }));
    const previewTotal = previewItems.reduce((sum, item) => sum + item.total, 0);
    receiptPreview.innerHTML = `
      ${previewItems.map((item) => `<div class="d-flex justify-content-between"><span>${item.name} x${item.qty}</span><span>${peso(item.total)}</span></div>`).join('')}
      <hr>
      <div class="d-flex justify-content-between fw-bold"><span>Total</span><span>${peso(previewTotal)}</span></div>
    `;
  }
}

function applyRoleRestrictions() {
  const role = user.role;

  const exportBtn = document.getElementById('exportBtn');
  if (exportBtn) exportBtn.classList.toggle('d-none', !can(role, 'export'));

  const manageProductsBtn = document.getElementById('manageProductsBtn');
  if (manageProductsBtn) manageProductsBtn.classList.toggle('d-none', !can(role, 'manageProducts'));

  const openReportsBtn = document.getElementById('openReportsBtn');
  if (openReportsBtn) openReportsBtn.classList.toggle('d-none', !can(role, 'openReports'));

  const inventoryCard = document.getElementById('inventoryChart')?.closest('.card');
  if (inventoryCard) inventoryCard.classList.toggle('d-none', !can(role, 'inventoryPerformance'));

  const createReorderBtn = document.getElementById('createReorderBtn');
  if (createReorderBtn) {
    createReorderBtn.disabled = !can(role, 'reorderManage');
    createReorderBtn.classList.toggle('d-none', !can(role, 'reorderManage'));
    if (can(role, 'reorderManage')) {
      createReorderBtn.onclick = () => {
        const criticalProducts = dataStore.products.filter((item) => item.stock <= 20).slice(0, 3);
        const summary = criticalProducts.length
          ? criticalProducts.map((item) => `${item.name} (${item.stock})`).join(', ')
          : 'general replenishment review';
        addNotification('Reorder list updated', `Manual supplier follow-up list saved for ${summary}.`, 'success');
        recordAudit('Reorder list updated', {
          module: 'Inventory',
          details: `Saved a manual reorder list covering ${summary} for supplier follow-up outside the system.`,
          level: 'success'
        });
        saveDataStore();
        if (document.documentElement.dataset.page === 'admin-dashboard') renderAdmin();
        showToast('Reorder list saved for manual supplier follow-up.', 'success');
      };
    }
  }

  const addProductBtn = document.getElementById('addProductBtn');
  if (addProductBtn) addProductBtn.classList.toggle('d-none', !can(role, 'productsEdit'));

  const productsPageDescription = document.getElementById('productsPageDescription');
  if (productsPageDescription) productsPageDescription.classList.toggle('d-none', role === 'staff');

  const productSearch = document.getElementById('productSearch');
  if (productSearch) productSearch.disabled = false;

  const saveProductBtn = document.getElementById('saveProductBtn');
  if (saveProductBtn) saveProductBtn.disabled = !(can(role, 'productsEdit') || can(role, 'productsStock'));

  const productForm = document.getElementById('productForm');
  if (productForm) {
    Array.from(productForm.querySelectorAll('input, select')).forEach((field) => {
      const label = field.parentElement.querySelector('.form-label')?.textContent || '';
      if (role === 'staff') {
        if ('readOnly' in field) field.readOnly = true;
        field.disabled = true;
      } else if (role === 'pharmacist') {
        const canEditStockOnly = /stock/i.test(label);
        if ('readOnly' in field) field.readOnly = !canEditStockOnly;
        field.disabled = !canEditStockOnly;
      } else {
        if ('readOnly' in field) field.readOnly = false;
        field.disabled = false;
      }
    });
  }
}

function renderProducts() {
  const table = document.getElementById('productsTable');
  const form = document.getElementById('productForm');
  const modalElement = document.getElementById('productModal');
  const modalTitle = document.getElementById('productModalTitle');
  const modalCaption = document.getElementById('productFormCaption');
  const saveButton = document.getElementById('saveProductBtn');
  const searchInput = document.getElementById('productSearch');
  const categoryFilter = document.getElementById('productCategoryFilter');
  const kindFilter = document.getElementById('productKindFilter');
  const toggleAdvancedBtn = document.getElementById('toggleAdvancedColumnsBtn');
  
  let showAdvancedColumns = false;
  const addProductBtn = document.getElementById('addProductBtn');
  const modal = modalElement ? bootstrap.Modal.getOrCreateInstance(modalElement) : null;

  if (!table || !form) return;

  const fields = {
    id: document.getElementById('productIdInput'),
    name: document.getElementById('productNameInput'),
    barcode: document.getElementById('barcodeInput'),
    batchId: document.getElementById('batchIdInput'),
    price: document.getElementById('priceInput'),
    stock: document.getElementById('stockInput'),
    category: document.getElementById('categoryInput'),
    dosageForm: document.getElementById('dosageFormInput'),
    supplierName: document.getElementById('supplierNameInput'),
    supplierContact: document.getElementById('supplierContactInput'),
    stockDeduction: document.getElementById('stockDeductionInput'),
    stockAdjustmentReason: document.getElementById('stockAdjustmentReasonInput'),
    expiration: document.getElementById('expirationInput'),
    shelf: document.getElementById('shelfInput'),
    type: document.getElementById('typeInput')
  };
  const stockAdjustmentSection = document.getElementById('stockAdjustmentSection');
  let supplierDirectory = [];

  let editingProductId = null;
  let stockOnlyMode = false;

  const syncSupplierContact = () => {
    const selectedSupplier = supplierDirectory.find((item) => item.supplierName === fields.supplierName?.value);
    if (!selectedSupplier || !fields.supplierContact) return;
    fields.supplierContact.value = selectedSupplier.supplierContact || '';
  };

  const populateSupplierOptions = (selectedSupplier = '') => {
    if (!fields.supplierName) return;
    supplierDirectory = getSupplierDirectory(dataStore.products);
    const optionMarkup = supplierDirectory.map((supplier) => (
      `<option value="${escapeHtml(supplier.supplierName)}">${escapeHtml(supplier.supplierName)}</option>`
    )).join('');
    fields.supplierName.innerHTML = `
      <option value="">Select supplier</option>
      ${optionMarkup}
    `;

    if (selectedSupplier && !supplierDirectory.some((item) => item.supplierName === selectedSupplier)) {
      fields.supplierName.insertAdjacentHTML(
        'beforeend',
        `<option value="${escapeHtml(selectedSupplier)}">${escapeHtml(selectedSupplier)}</option>`
      );
    }

    fields.supplierName.value = selectedSupplier || '';
  };

  const resetForm = () => {
    form.reset();
    if (fields.id) fields.id.value = '';
    if (fields.category) fields.category.value = 'Medicine';
    if (fields.dosageForm) fields.dosageForm.value = 'Tablet';
    if (fields.batchId) fields.batchId.value = '';
    populateSupplierOptions();
    if (fields.supplierName) fields.supplierName.value = '';
    if (fields.supplierContact) fields.supplierContact.value = '';
    if (fields.type) fields.type.value = 'OTC';
    if (fields.stockDeduction) fields.stockDeduction.value = '0';
    if (fields.stockAdjustmentReason) fields.stockAdjustmentReason.value = '';
    stockOnlyMode = false;
  };

  const updateModalCopy = () => {
    const isMedicalSupply = fields.category?.value === 'Medical Supply';
    if (fields.type) fields.type.disabled = Boolean(isMedicalSupply);

    if (stockAdjustmentSection) {
      stockAdjustmentSection.classList.toggle('d-none', !editingProductId);
    }

    if (stockOnlyMode) {
      if (modalTitle) modalTitle.textContent = 'Update Stock';
      if (modalCaption) modalCaption.textContent = 'Adjust the live stock count for this product, including damaged or expired deductions.';
      if (saveButton) saveButton.textContent = 'Save Stock';
      return;
    }

    if (editingProductId) {
      if (modalTitle) modalTitle.textContent = 'Edit Product';
      if (modalCaption) modalCaption.textContent = 'Update pricing, stock, product details, and deduct damaged or expired items.';
      if (saveButton) saveButton.textContent = 'Save Changes';
      return;
    }

    if (modalTitle) modalTitle.textContent = 'Add Product';
    if (modalCaption) modalCaption.textContent = 'Create a new medicine record in the catalog.';
    if (saveButton) saveButton.textContent = 'Save Product';
  };

  const fillForm = (product) => {
    if (!product) return;
    if (fields.id) fields.id.value = product.id;
    if (fields.name) fields.name.value = product.name;
    if (fields.barcode) fields.barcode.value = product.barcode;
    if (fields.batchId) fields.batchId.value = product.batchId || '';
    if (fields.price) fields.price.value = product.price;
    if (fields.stock) fields.stock.value = product.stock;
    if (fields.category) fields.category.value = product.category || 'Medicine';
    if (fields.dosageForm) fields.dosageForm.value = product.dosageForm || 'Tablet';
    populateSupplierOptions(product.supplierName || '');
    if (fields.supplierName) fields.supplierName.value = product.supplierName || '';
    if (fields.supplierContact) fields.supplierContact.value = product.supplierContact || '';
    if (fields.stockDeduction) fields.stockDeduction.value = '0';
    if (fields.stockAdjustmentReason) fields.stockAdjustmentReason.value = '';
    if (fields.expiration) fields.expiration.value = product.expiration;
    if (fields.shelf) fields.shelf.value = product.shelf;
    if (fields.type) fields.type.value = product.type;
  };

  if (fields.supplierName) {
    fields.supplierName.addEventListener('change', syncSupplierContact);
  }

  populateSupplierOptions();

  const getFormProduct = () => {
    const rawName = fields.name?.value.trim() || '';
    const rawBarcode = fields.barcode?.value.trim() || '';
    const rawPrice = Number(fields.price?.value || 0);
    const rawStock = Number(fields.stock?.value || 0);
    const rawCategory = fields.category?.value || 'Medicine';
    const rawDosageForm = fields.dosageForm?.value || (rawCategory === 'Medical Supply' ? 'Medical Supply' : 'Tablet');
    const normalizedDosageForm = rawCategory === 'Medical Supply' ? 'Medical Supply' : rawDosageForm;
    const normalizedType = rawCategory === 'Medical Supply' ? 'OTC' : (fields.type?.value || 'OTC');
    const rawSupplierName = fields.supplierName?.value.trim() || '';
    const rawSupplierContact = fields.supplierContact?.value.trim() || '';
    const rawStockDeduction = Number(fields.stockDeduction?.value || 0);
    const rawStockAdjustmentReason = fields.stockAdjustmentReason?.value || '';
    const rawBatchId = fields.batchId?.value.trim() || '';
    const rawExpiration = fields.expiration?.value || '';
    const rawShelf = fields.shelf?.value.trim() || '';

    if (stockOnlyMode) {
      if (!editingProductId) return { error: 'No product selected for stock update.' };
      if (!Number.isFinite(rawStock) || rawStock < 0) return { error: 'Enter a valid stock quantity.' };
      const existingProduct = dataStore.products.find((item) => item.id === editingProductId);
      if (!existingProduct) return { error: 'The selected product no longer exists.' };
      if (!Number.isFinite(rawStockDeduction) || rawStockDeduction < 0) return { error: 'Enter a valid stock deduction quantity.' };
      if (rawStockDeduction > rawStock) return { error: 'Stock deduction cannot be greater than the stock on hand.' };
      if (rawStockDeduction > 0 && !rawStockAdjustmentReason) return { error: 'Select why stock is being deducted.' };
      const adjustedStock = Math.max(0, rawStock - rawStockDeduction);
      return {
        product: {
          ...existingProduct,
          stock: adjustedStock,
          category: rawCategory,
          dosageForm: normalizedDosageForm,
          type: normalizedType
        },
        stockAdjustment: rawStockDeduction > 0 ? {
          amount: rawStockDeduction,
          reason: rawStockAdjustmentReason,
          previousStock: rawStock,
          newStock: adjustedStock
        } : null
      };
    }

    if (!rawName) return { error: 'Product name is required.' };
    if (!rawBarcode) return { error: 'Barcode is required.' };
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) return { error: 'Enter a valid price greater than zero.' };
    if (!Number.isFinite(rawStock) || rawStock < 0) return { error: 'Enter a valid stock quantity.' };
    if (!rawCategory) return { error: 'Category is required.' };
    if (!normalizedDosageForm) return { error: 'Dosage form is required.' };
    if (!rawSupplierName) return { error: 'Supplier name is required.' };
    if (!Number.isFinite(rawStockDeduction) || rawStockDeduction < 0) return { error: 'Enter a valid stock deduction quantity.' };
    if (rawStockDeduction > rawStock) return { error: 'Stock deduction cannot be greater than the stock on hand.' };
    if (rawStockDeduction > 0 && !rawStockAdjustmentReason) return { error: 'Select why stock is being deducted.' };
    if (!rawExpiration) return { error: 'Expiration date is required.' };
    if (!rawShelf) return { error: 'Shelf location is required.' };
    const adjustedStock = Math.max(0, rawStock - rawStockDeduction);

    return {
      product: normalizeProduct({
        id: Number(fields.id?.value) || Date.now(),
        name: rawName,
        barcode: rawBarcode,
        batchId: rawBatchId,
        price: rawPrice,
        stock: adjustedStock,
        category: rawCategory,
        dosageForm: normalizedDosageForm,
        supplierName: rawSupplierName,
        supplierContact: rawSupplierContact,
        expiration: rawExpiration,
        shelf: rawShelf,
        type: normalizedType
      }, Number(fields.id?.value) || Date.now()),
      stockAdjustment: rawStockDeduction > 0 ? {
        amount: rawStockDeduction,
        reason: rawStockAdjustmentReason,
        previousStock: rawStock,
        newStock: adjustedStock
      } : null
    };
  };

  const renderRows = (query = '', category = 'all', kind = 'all') => {
    const filteredProducts = dataStore.products
      .slice()
      .sort((left, right) => left.name.localeCompare(right.name))
      .filter((item) => {
        const categoryMatches = category === 'all' || (item.category || 'Medicine') === category;
        if (!categoryMatches) return false;
        const kindMatches = kind === 'all'
          || item.type === kind
          || item.dosageForm === kind
          || item.category === kind;
        if (!kindMatches) return false;
        const text = `${item.name} ${item.barcode} ${item.category || ''} ${item.dosageForm || ''} ${item.supplierName || ''} ${item.supplierContact || ''}`.toLowerCase();
        return text.includes(query.toLowerCase());
      });

    const groupedProducts = Object.values(filteredProducts.reduce((groups, item) => {
      const groupKey = `${item.barcode}||${item.name}`;
      if (!groups[groupKey]) {
        groups[groupKey] = {
          barcode: item.barcode,
          name: item.name,
          category: item.category,
          dosageForm: item.dosageForm,
          type: item.type,
          supplierName: item.supplierName,
          supplierContact: item.supplierContact,
          items: []
        };
      }
      groups[groupKey].items.push(item);
      return groups;
    }, {}));

    const groupedList = groupedProducts
      .map((group) => ({
        ...group,
        items: group.items.slice().sort((left, right) => left.expiration.localeCompare(right.expiration))
      }))
      .sort((left, right) => left.name.localeCompare(right.name));

    const colspanCount = showAdvancedColumns ? 12 : 8;
    const headerCells = ['Product Name'];
    if (showAdvancedColumns) {
      headerCells.push('Barcode');
    }
    headerCells.push('Category');
    if (showAdvancedColumns) {
      headerCells.push('Dosage Form', 'Supplier');
    }
    headerCells.push('Type', 'Price', 'Stock', 'Expiration');
    if (showAdvancedColumns) {
      headerCells.push('Shelf Location');
    }
    headerCells.push('Status', 'Actions');

    const rows = groupedList.length
      ? groupedList.flatMap((group, groupIndex) => {
          const totalStock = group.items.reduce((sum, item) => sum + item.stock, 0);
          const batchCount = group.items.length;
          const firstItem = group.items[0];
          const groupStatus = batchCount > 1 ? {
            label: 'Multiple batches',
            className: 'bg-secondary-subtle text-secondary'
          } : getStatus(firstItem);
          const expirationDisplay = batchCount > 1
            ? `<span class="badge bg-secondary-subtle text-secondary rounded-pill">${batchCount} batches</span>`
            : firstItem.expiration;
          const detailId = `batchDetails-${groupIndex}`;

          const summaryActions = [];
          if (batchCount > 1) {
            summaryActions.push(
              `<button class="btn btn-outline-primary btn-sm" type="button" data-bs-toggle="collapse" data-bs-target="#${detailId}" aria-expanded="false">View ${batchCount} batches</button>`
            );
          } else if (can(user.role, 'productsEdit')) {
            summaryActions.push(`<button class="btn btn-light btn-sm edit-product" data-id="${firstItem.id}"><i class="bi bi-pencil-square"></i></button>`);
            summaryActions.push(`<button class="btn btn-outline-danger btn-sm delete-product" data-id="${firstItem.id}"><i class="bi bi-trash3"></i></button>`);
          } else if (can(user.role, 'productsStock')) {
            summaryActions.push(`<button class="btn btn-warning btn-sm edit-stock" data-id="${firstItem.id}"><i class="bi bi-pencil-square"></i> Stock</button>`);
          } else {
            summaryActions.push('<button class="btn btn-outline-secondary btn-sm" disabled>View</button>');
          }

          let row = `
      <tr>
        <td><div class="fw-semibold">${group.name}</div><small class="text-muted">${group.barcode} | ${group.dosageForm}</small>${batchCount > 1 ? `<div class="text-muted small">Total stock: ${totalStock} across ${batchCount} batches</div>` : ''}</td>`;
          if (showAdvancedColumns) {
            row += `<td>${group.barcode}</td>`;
          }
          row += `<td><span class="badge bg-info-subtle text-info rounded-pill">${group.category}</span></td>`;
          if (showAdvancedColumns) {
            row += `<td>${group.dosageForm}</td>`;
            row += `<td><div>${escapeHtml(group.supplierName || 'Unassigned Supplier')}</div><small class="text-muted">${escapeHtml(group.supplierContact || 'No contact')}</small></td>`;
          }
          row += `<td><span class="badge ${group.type === 'RX' ? 'bg-danger-subtle text-danger' : 'bg-success-subtle text-success'} rounded-pill">${group.type}</span></td>
        <td>${peso(firstItem.price)}</td>
        <td>${totalStock}</td>
        <td>${expirationDisplay}</td>`;
          if (showAdvancedColumns) {
            row += `<td>${firstItem.shelf}</td>`;
          }
          row += `<td><span class="badge ${groupStatus.className} rounded-pill">${groupStatus.label}</span></td>
        <td>
          <div class="d-flex gap-2">
            ${summaryActions.join('')}
          </div>
        </td>
      </tr>
    `;

          if (batchCount > 1) {
            const batchRows = group.items.map((item) => {
              const status = getStatus(item);
              const actions = [];
              if (can(user.role, 'productsEdit')) {
                actions.push(`<button class="btn btn-light btn-sm edit-product" data-id="${item.id}"><i class="bi bi-pencil-square"></i></button>`);
                actions.push(`<button class="btn btn-outline-danger btn-sm delete-product" data-id="${item.id}"><i class="bi bi-trash3"></i></button>`);
              } else if (can(user.role, 'productsStock')) {
                actions.push(`<button class="btn btn-warning btn-sm edit-stock" data-id="${item.id}"><i class="bi bi-pencil-square"></i> Stock</button>`);
              } else {
                actions.push('<button class="btn btn-outline-secondary btn-sm" disabled>View</button>');
              }

              return `
                <tr>
                  <td><div class="fw-semibold">${escapeHtml(item.batchId)}</div><small class="text-muted">${item.expiration} · ${escapeHtml(item.shelf)}</small></td>
                  <td>${item.stock}</td>
                  <td><span class="badge ${status.className} rounded-pill">${status.label}</span></td>
                  <td>${actions.join('')}</td>
                </tr>
              `;
            }).join('');

            row += `
        <tr class="collapse show" id="${detailId}">
          <td colspan="${colspanCount}">
            <div class="p-2 border rounded-3 bg-white">
              <div class="fw-semibold mb-2">Batch details</div>
              <div class="table-responsive">
                <table class="table table-sm mb-0">
                  <thead>
                    <tr>
                      <th>Batch / Shelf</th>
                      <th>Stock</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${batchRows}
                  </tbody>
                </table>
              </div>
            </div>
          </td>
        </tr>
      `;
          }

          return row;
        })
      : `<tr><td colspan="${colspanCount}" class="text-center text-muted py-4">No products matched your search.</td></tr>`;
    
    const headers = headerCells.map(cell => `<th>${cell}</th>`).join('');
    table.innerHTML = `<thead><tr>${headers}</tr></thead><tbody>${rows}</tbody>`;
  };

  addProductBtn?.addEventListener('click', () => {
    editingProductId = null;
    stockOnlyMode = false;
    resetForm();
    updateModalCopy();
  });

  fields.category?.addEventListener('change', () => {
    const isMedicalSupply = fields.category?.value === 'Medical Supply';
    if (fields.dosageForm) {
      fields.dosageForm.value = isMedicalSupply ? 'Medical Supply' : 'Tablet';
    }
    if (fields.type) {
      fields.type.value = isMedicalSupply ? 'OTC' : (fields.type.value || 'OTC');
      fields.type.disabled = isMedicalSupply;
    }
  });

  const refreshProductRows = () => renderRows(
    searchInput?.value || '',
    categoryFilter?.value || 'all',
    kindFilter?.value || 'all'
  );

  searchInput?.addEventListener('input', refreshProductRows);

  categoryFilter?.addEventListener('change', refreshProductRows);
  kindFilter?.addEventListener('change', refreshProductRows);

  toggleAdvancedBtn?.addEventListener('click', () => {
    showAdvancedColumns = !showAdvancedColumns;
    toggleAdvancedBtn.classList.toggle('btn-light');
    toggleAdvancedBtn.classList.toggle('btn-primary');
    refreshProductRows();
  });

  saveButton?.addEventListener('click', () => {
    if (!(can(user.role, 'productsEdit') || can(user.role, 'productsStock'))) {
      showToast('You do not have permission to save product changes.', 'danger');
      return;
    }

    const { product, stockAdjustment, error } = getFormProduct();
    if (error) {
      showToast(error, 'danger');
      return;
    }

    const existingProduct = dataStore.products.find((item) =>
      item.barcode.toLowerCase() === product.barcode.toLowerCase()
      && item.batchId.toLowerCase() === product.batchId.toLowerCase()
      && item.id !== product.id
    );

    if (!stockOnlyMode && existingProduct && !editingProductId) {
      const shouldAddStock = window.confirm(
        `The medicine ${existingProduct.name} is already on the system with this batch.\n` +
        `Do you want to add ${product.stock} more unit${product.stock === 1 ? '' : 's'} to the existing batch?`
      );
      if (!shouldAddStock) return;

      const updatedProduct = {
        ...existingProduct,
        stock: existingProduct.stock + product.stock
      };
      dataStore.products = dataStore.products.map((item) =>
        item.id === existingProduct.id ? updatedProduct : item
      );
      addNotification('Stock added', `${product.stock} units were added to ${existingProduct.name}.`, 'success');
      recordAudit('Product restocked', {
        module: 'Products',
        details: `${product.stock} units were added to ${existingProduct.name} (batch ${existingProduct.batchId}).`, 
        level: 'success'
      });
      showToast('Stock added to existing medicine successfully.', 'success');
      saveDataStore();
      refreshProductRows();
      modal?.hide();
      return;
    }

    if (editingProductId) {
      const existingProduct = dataStore.products.find((item) => item.id === editingProductId);
      if (!existingProduct) {
        showToast('The product you were editing could not be found.', 'danger');
        return;
      }

      dataStore.products = dataStore.products.map((item) => item.id === editingProductId ? { ...existingProduct, ...product, id: editingProductId } : item);
      if (stockAdjustment) {
        addNotification(
          'Stock adjusted',
          `${existingProduct.name} reduced by ${stockAdjustment.amount} due to ${stockAdjustment.reason.toLowerCase()}. New stock: ${stockAdjustment.newStock}.`,
          stockAdjustment.reason === 'Expired' ? 'warning' : 'info'
        );
      } else {
        addNotification('Product updated', `${existingProduct.name} was updated successfully.`, 'info');
      }
      recordAudit(stockOnlyMode ? 'Product stock updated' : 'Product updated', {
        module: 'Products',
        details: stockAdjustment
          ? `${existingProduct.name} stock reduced by ${stockAdjustment.amount} because it was marked ${stockAdjustment.reason.toLowerCase()}. Stock changed from ${stockAdjustment.previousStock} to ${stockAdjustment.newStock}.`
          : stockOnlyMode
            ? `${existingProduct.name} stock changed from ${existingProduct.stock} to ${product.stock}.`
            : `${existingProduct.name} details were updated.`,
        level: 'info'
      });
      showToast(
        stockAdjustment
          ? `Stock reduced for ${stockAdjustment.reason.toLowerCase()} items.`
          : stockOnlyMode
            ? 'Stock updated successfully.'
            : 'Product updated successfully.',
        'success'
      );
    } else {
      const nextId = dataStore.products.reduce((maxId, item) => Math.max(maxId, item.id), 0) + 1;
      const newProduct = { ...product, id: nextId };
      dataStore.products = [...dataStore.products, newProduct];
      addNotification('Product added', `${newProduct.name} was added to the product catalog.`, 'success');
      recordAudit('Product created', {
        module: 'Products',
        details: `${newProduct.name} was added to the catalog at ${peso(newProduct.price)}.`,
        level: 'success'
      });
      showToast('Product added successfully.', 'success');
    }

    saveDataStore();
    refreshProductRows();
    modal?.hide();
  });

  table.addEventListener('click', (event) => {
    const editButton = event.target.closest('.edit-product');
    if (editButton) {
      editingProductId = Number(editButton.dataset.id);
      stockOnlyMode = false;
      fillForm(dataStore.products.find((item) => item.id === editingProductId));
      updateModalCopy();
      modal?.show();
      return;
    }

    const editStockButton = event.target.closest('.edit-stock');
    if (editStockButton) {
      editingProductId = Number(editStockButton.dataset.id);
      stockOnlyMode = true;
      fillForm(dataStore.products.find((item) => item.id === editingProductId));
      updateModalCopy();
      modal?.show();
      return;
    }

    const deleteButton = event.target.closest('.delete-product');
    if (!deleteButton) return;

    const productId = Number(deleteButton.dataset.id);
    const product = dataStore.products.find((item) => item.id === productId);
    if (!product) return;

    if (!window.confirm(`Remove ${product.name} from the product catalog?`)) return;

    dataStore.products = dataStore.products.filter((item) => item.id !== productId);
    cart = cart.filter((item) => item.id !== productId);
    persistCart();
    addNotification('Product removed', `${product.name} was removed from the product catalog.`, 'warning');
    recordAudit('Product removed', {
      module: 'Products',
      details: `${product.name} was removed from the catalog.`,
      level: 'warning'
    });
    saveDataStore();
    refreshProductRows();
    showToast('Product removed successfully.', 'warning');
  });

  modalElement?.addEventListener('hidden.bs.modal', () => {
    editingProductId = null;
    stockOnlyMode = false;
    resetForm();
    updateModalCopy();
  });

  resetForm();
  updateModalCopy();
  refreshProductRows();
}

function renderInventory() {
  const table = document.getElementById('inventoryTable');
  const searchInput = document.getElementById('inventorySearch');
  const categoryFilter = document.getElementById('inventoryCategoryFilter');
  const summaryHost = document.getElementById('inventorySummaryCards');
  const filterProducts = (query = '', category = 'all') => {
    const normalizedQuery = query.trim().toLowerCase();
    return dataStore.products.filter((item) => {
      const categoryMatches = category === 'all' || (item.category || 'Medicine') === category;
      if (!categoryMatches) return false;
      if (!normalizedQuery) return true;
      const searchText = `${item.name} ${item.barcode} ${item.category || ''} ${item.dosageForm || ''} ${item.shelf}`.toLowerCase();
      return searchText.includes(normalizedQuery);
    });
  };

  const drawInventory = (query = '', category = 'all') => {
    const filteredProducts = filterProducts(query, category);

    if (summaryHost) {
      const outOfStock = filteredProducts.filter((item) => item.stock <= 0).length;
      const critical = filteredProducts.filter((item) => item.stock > 0 && item.stock <= 8).length;
      const low = filteredProducts.filter((item) => item.stock > 8 && item.stock <= 20).length;
      const expiringSoon = filteredProducts.filter((item) => {
        const days = Math.ceil((new Date(item.expiration) - new Date()) / 86400000);
        return days >= 0 && days <= 60;
      }).length;
      const normal = filteredProducts.length - outOfStock - critical - low;

      const cards = [
        { label: 'Total Items', value: filteredProducts.length, icon: 'bi-box-seam', tone: 'primary' },
        { label: 'Critical Stock', value: critical, icon: 'bi-exclamation-octagon', tone: 'danger' },
        { label: 'Low Stock', value: low, icon: 'bi-thermometer-low', tone: 'warning' },
        { label: 'Expiring Soon', value: expiringSoon, icon: 'bi-hourglass-split', tone: 'slate' },
        { label: 'Healthy Stock', value: Math.max(normal, 0), icon: 'bi-check-circle', tone: 'success' }
      ];

      summaryHost.innerHTML = cards.map((card) => `
        <div class="col-xl col-md-6">
          <div class="inventory-summary-card tone-${card.tone}">
            <div class="inventory-summary-icon"><i class="bi ${card.icon}"></i></div>
            <div>
              <div class="inventory-summary-label">${card.label}</div>
              <div class="inventory-summary-value">${card.value}</div>
            </div>
          </div>
        </div>
      `).join('');
    }

    if (table) {
      const rows = filteredProducts.length ? filteredProducts.map((item) => `
      <tr>
        <td>
          <div class="fw-semibold">${item.name}</div>
          <small class="text-muted">${item.barcode} | ${item.category} | ${item.dosageForm}</small>
        </td>
        <td><span class="inventory-stock-pill">${item.stock}</span></td>
        <td>${item.expiration}</td>
        <td>${item.shelf}</td>
        <td><span class="badge ${getStatus(item).className} rounded-pill">${getStatus(item).label}</span></td>
      </tr>`).join('') : '<tr><td colspan="5" class="text-center text-muted py-4">No inventory items matched your search.</td></tr>';
      table.innerHTML = `<thead><tr><th>Product</th><th>Stock</th><th>Expiration</th><th>Shelf</th><th>Status</th></tr></thead><tbody>${rows}</tbody>`;
    }

    const alerts = document.getElementById('inventoryAlerts');
    if (alerts) {
      const alertItems = filteredProducts.filter((item) => getStatus(item).label !== 'Normal');
      alerts.innerHTML = alertItems.length ? alertItems.map((item) => `
      <div class="alert-item">
        <div class="d-flex justify-content-between align-items-start gap-3">
          <div>
            <h6 class="fw-semibold mb-1">${item.name}</h6>
            <p class="text-muted small mb-0">${item.stock} units available | expires ${item.expiration}</p>
          </div>
          <span class="badge ${getStatus(item).className} rounded-pill">${getStatus(item).label}</span>
        </div>
      </div>`).join('') : '<div class="text-muted small">No alerts matched your search.</div>';
    }

    const reorder = document.getElementById('reorderRecommendations');
    if (reorder) {
      const reorderItems = filteredProducts.filter((item) => item.stock <= 28);
      reorder.innerHTML = renderSupplierGroupedReorderCards(reorderItems, 'No reorder recommendations matched your search.');
    }
  };

  if (searchInput && !searchInput.dataset.inventorySearchBound) {
    searchInput.addEventListener('input', (event) => {
      drawInventory(event.target.value, categoryFilter?.value || 'all');
    });
    searchInput.dataset.inventorySearchBound = 'true';
  }

  if (categoryFilter && !categoryFilter.dataset.inventoryCategoryBound) {
    categoryFilter.addEventListener('change', (event) => {
      drawInventory(searchInput?.value || '', event.target.value);
    });
    categoryFilter.dataset.inventoryCategoryBound = 'true';
  }

  drawInventory(searchInput?.value || '', categoryFilter?.value || 'all');
}

function persistCart() {
  localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart));
}

function renderSales() {
  const productGrid = document.getElementById('salesProductGrid');
  const cartTable = document.getElementById('cartTable');
  const salesSummaryChip = document.querySelector('.sales-summary-chip');
  const salesHistoryList = document.getElementById('salesHistoryList');
  const searchInput = document.getElementById('salesSearch');
  const paymentInput = document.getElementById('paymentInput');
  const categoryList = document.getElementById('salesCategoryList');
  let activeCategory = 'all';

  const getProductById = (productId) => dataStore.products.find((item) => item.id === Number(productId));
  const getSalesProductKey = (item) => String(item.barcode || item.name || item.id).trim().toLowerCase();
  const getTotalStockForSalesProduct = (item) => dataStore.products
    .filter((product) => getSalesProductKey(product) === getSalesProductKey(item))
    .reduce((sum, product) => sum + product.stock, 0);
  const getSalesProductBatches = (item) => dataStore.products
    .filter((product) => getSalesProductKey(product) === getSalesProductKey(item))
    .sort((left, right) => String(left.expiration || '').localeCompare(String(right.expiration || '')));

  const getSalesCategories = () => {
    const groups = [
      { key: 'all', label: 'All Items' },
      { key: 'medicine', label: 'Medicines' },
      { key: 'medical-supply', label: 'Medical Supply' },
      { key: 'otc', label: 'OTC' },
      { key: 'rx', label: 'Prescription' },
      { key: 'tablet', label: 'Tablet' },
      { key: 'syrup', label: 'Syrup' },
      { key: 'vial', label: 'Vials' },
      { key: 'cream', label: 'Cream / Ointment' }
    ];
    return groups;
  };

  const categoryMatchesProduct = (item, categoryKey) => {
    if (categoryKey === 'all') return true;
    if (categoryKey === 'medicine') return item.category === 'Medicine';
    if (categoryKey === 'medical-supply') return item.category === 'Medical Supply';
    if (categoryKey === 'otc') return item.type === 'OTC';
    if (categoryKey === 'rx') return item.type === 'RX';
    if (categoryKey === 'tablet') return item.dosageForm === 'Tablet';
    if (categoryKey === 'syrup') return item.dosageForm === 'Syrup';
    if (categoryKey === 'vial') return item.dosageForm === 'Vial';
    if (categoryKey === 'cream') return ['Cream', 'Ointment'].includes(item.dosageForm);
    return true;
  };

  const getProductPhotoQuery = (item) => {
    const name = item.name.toLowerCase();
    const supplyQueries = [
      ['diaper', 'adult diaper,medical supply'],
      ['mask', 'surgical mask,medical supply'],
      ['glove', 'nitrile gloves,medical supply'],
      ['cotton', 'cotton balls,medical supply'],
      ['gauze', 'gauze pad,medical supply'],
      ['bandage', 'elastic bandage,medical supply'],
      ['tape', 'medical tape,medical supply'],
      ['thermometer', 'digital thermometer,medical'],
      ['pregnancy', 'pregnancy test kit,medical'],
      ['nebulizer', 'nebulizer mask,medical'],
      ['syringe', 'syringe,medical supply'],
      ['alcohol', 'alcohol pads,medical supply'],
      ['urine', 'urine bag,medical supply'],
      ['wheelchair', 'wheelchair cushion,medical supply'],
      ['first aid', 'first aid kit,medical'],
      ['hot and cold', 'hot cold pack,medical']
    ];
    const medicineQueries = [
      ['syrup', 'medicine syrup bottle'],
      ['insulin', 'insulin vial,medicine'],
      ['ceftriaxone', 'medicine vial,injection'],
      ['cream', 'medicine cream tube'],
      ['ointment', 'medicine ointment tube'],
      ['drops', 'eye drops,medicine'],
      ['salts', 'oral rehydration salts,medicine'],
      ['capsule', 'medicine capsules'],
      ['tablet', 'medicine tablets']
    ];
    const rules = item.category === 'Medical Supply' ? supplyQueries : medicineQueries;
    const matchedQuery = rules.find(([keyword]) => name.includes(keyword.toLowerCase()));
    if (matchedQuery) return matchedQuery[1];
    if (item.dosageForm === 'Capsule') return 'medicine capsules';
    if (item.dosageForm === 'Syrup') return 'medicine syrup bottle';
    if (item.dosageForm === 'Vial') return 'medicine vial';
    if (['Cream', 'Ointment'].includes(item.dosageForm)) return 'medicine cream tube';
    return item.category === 'Medical Supply' ? 'medical supply product' : 'medicine tablets';
  };

  const getProductVisual = (item) => {
    let visual = { icon: 'bi-capsule', accent: item.type === 'RX' ? 'rx' : 'otc' };
    if (item.category === 'Medical Supply') visual = { icon: 'bi-bandaid', accent: 'supply' };
    if (item.dosageForm === 'Syrup') visual = { icon: 'bi-capsule-pill', accent: 'syrup' };
    if (item.dosageForm === 'Vial') visual = { icon: 'bi-eyedropper', accent: 'vial' };
    if (item.dosageForm === 'Cream' || item.dosageForm === 'Ointment') visual = { icon: 'bi-droplet-half', accent: 'topical' };
    const query = getProductPhotoQuery(item).split(',').map((part) => encodeURIComponent(part.trim())).join(',');
    return {
      ...visual,
      imageUrl: item.imageUrl || `https://loremflickr.com/240/240/${query}?lock=${Number(item.id) || 1}`
    };
  };

  const renderCategoryRail = () => {
    if (!categoryList) return;
    categoryList.innerHTML = getSalesCategories().map((category) => `
      <button
        type="button"
        class="sales-category-btn ${activeCategory === category.key ? 'active' : ''}"
        data-category="${category.key}"
      >
        ${category.label}
      </button>
    `).join('');
  };

  cart = cart.map((item) => {
    const product = getSalesProductBatches(item)[0] || getProductById(item.id);
    if (!product) return null;
    const totalStock = getTotalStockForSalesProduct(product);
    const nextQty = Math.min(Number(item.qty) || 1, totalStock);
    if (nextQty <= 0) return null;
    return {
      ...product,
      qty: Math.max(1, nextQty),
      totalStock
    };
  }).filter(Boolean).reduce((items, item) => {
    const existingItem = items.find((entry) => getSalesProductKey(entry) === getSalesProductKey(item));
    if (!existingItem) return [...items, item];
    const totalStock = getTotalStockForSalesProduct(item);
    existingItem.qty = Math.min(totalStock, existingItem.qty + item.qty);
    existingItem.totalStock = totalStock;
    return items;
  }, []);

  const drawProducts = (query = '') => {
    if (!productGrid) return;
    const filteredProducts = dataStore.products.filter((item) => {
      const textMatch = (`${item.name} ${item.barcode}`.toLowerCase()).includes(query.toLowerCase());
      return textMatch && categoryMatchesProduct(item, activeCategory);
    });
    const visibleProducts = Array.from(filteredProducts.reduce((groups, item) => {
      const key = getSalesProductKey(item);
      const currentItem = groups.get(key);
      if (!currentItem || String(item.expiration || '').localeCompare(String(currentItem.expiration || '')) < 0) {
        groups.set(key, item);
      }
      return groups;
    }, new Map()).values());

    if (!visibleProducts.length) {
      productGrid.innerHTML = `
        <div class="col-12">
          <div class="text-center text-muted py-4 border rounded-4 bg-light-subtle">
            No products matched your search.
          </div>
        </div>`;
      return;
    }

    productGrid.innerHTML = visibleProducts.map((item) => {
      const cartItem = cart.find((entry) => getSalesProductKey(entry) === getSalesProductKey(item));
      const totalStock = getTotalStockForSalesProduct(item);
      const isOutOfStock = totalStock <= 0;
      const hasReachedStockLimit = cartItem && cartItem.qty >= totalStock;
      const visual = getProductVisual(item);
      const typeBadge = item.type === 'RX' 
        ? '<span class="sales-type-pill is-rx">RX</span>'
        : '<span class="sales-type-pill is-otc">OTC</span>';
      return `
      <div class="col-lg-4 col-md-6">
        <div class="sales-product-tile">
          <div class="sales-product-media ${visual.accent}">
            <img src="${escapeHtml(visual.imageUrl)}" alt="${escapeHtml(item.name)} photo" loading="lazy" onerror="this.classList.add('d-none'); this.nextElementSibling.classList.remove('d-none');">
            <i class="bi ${visual.icon} d-none"></i>
          </div>
          <div class="sales-product-copy">
            <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
              <div>
                <h6 class="fw-semibold mb-1">${item.name}</h6>
                <div class="sales-product-meta">${item.category} | ${item.dosageForm} | Shelf ${item.shelf}</div>
              </div>
              <span class="sales-stock-pill">${totalStock}</span>
            </div>
            <div class="d-flex align-items-center gap-2 mb-3">
              ${typeBadge}
              <span class="sales-barcode-tag">${item.barcode}</span>
            </div>
            <div class="d-flex justify-content-between align-items-center">
              <strong class="sales-product-price">${peso(item.price)}</strong>
              <button class="btn btn-primary btn-sm sales-add-btn add-cart-btn" data-id="${item.id}" ${isOutOfStock || hasReachedStockLimit ? 'disabled' : ''}>
                <i class="bi bi-plus-lg me-1"></i>${isOutOfStock ? 'Out' : hasReachedStockLimit ? 'Max' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      </div>`;
    }).join('');
  };

  const getSalesTotals = () => {
    const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
    const discount = 0;
    const total = subtotal;
    return { subtotal, discount, total };
  };

  const updateSalesHeader = () => {
    if (!salesSummaryChip) return;
    const todaySummary = getTodaySalesSummary();
    salesSummaryChip.innerHTML = `<i class="bi bi-receipt-cutoff me-2"></i>Today: ${todaySummary.transactions} transaction${todaySummary.transactions === 1 ? '' : 's'} | ${peso(todaySummary.gross)}`;
  };

  const updateSummary = () => {
    const { subtotal, discount, total } = getSalesTotals();
    document.getElementById('subtotalValue').textContent = peso(subtotal);
    document.getElementById('totalValue').textContent = peso(total);
    const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value;
    if (paymentMethod === 'cash') {
      const payment = Number(paymentInput?.value || 0);
      document.getElementById('changeValue').textContent = peso(Math.max(payment - total, 0));
    }
  };

  const drawSalesHistory = () => {
    if (!salesHistoryList) return;

    if (!dataStore.transactions.length) {
      salesHistoryList.innerHTML = '<div class="sales-history-empty">No completed sales yet. Your transaction details will stay here after each checkout.</div>';
      return;
    }

    salesHistoryList.innerHTML = dataStore.transactions.slice(0, 12).map((transaction) => {
      const itemSummary = (transaction.items || [])
        .map((item) => `${item.name} x${item.qty}`)
        .join(', ');

      return `
        <article class="sales-history-item">
          <div class="sales-history-meta">
            <div>
              <div class="sales-history-id">${escapeHtml(transaction.id)}</div>
              <div class="sales-history-time">${escapeHtml(formatDateTime(transaction.createdAt, 'Unknown time'))}</div>
            </div>
            <div class="sales-history-total">${escapeHtml(peso(transaction.total || 0))}</div>
          </div>
          <div class="sales-history-items">${escapeHtml(itemSummary || 'No item details saved.')}</div>
          <div class="sales-history-actions">
            <span class="sales-history-method">${escapeHtml((transaction.paymentMethod || 'cash').toUpperCase())}</span>
            <button class="btn btn-light btn-sm rounded-pill view-transaction-btn" type="button" data-transaction-id="${escapeHtml(transaction.id)}">
              <i class="bi bi-eye me-1"></i>View Details
            </button>
          </div>
        </article>
      `;
    }).join('');
  };

  const drawCart = () => {
    if (!cartTable) return;
    if (!cart.length) {
      cartTable.innerHTML = '<thead><tr><th class="cart-col-item">Item</th><th class="cart-col-qty">Qty</th><th class="cart-col-price">Price</th><th class="cart-col-total">Total</th></tr></thead><tbody><tr><td colspan="4" class="text-center text-muted py-4">Cart is empty. Add products to start a transaction.</td></tr></tbody>';
    } else {
      const rows = cart.map((item) => {
        const availableStock = getTotalStockForSalesProduct(item);
        const typeBadge = item.type === 'RX' 
          ? '<span class="sales-type-pill is-rx">RX</span>'
          : '<span class="sales-type-pill is-otc">OTC</span>';
        return `
        <tr>
          <td class="cart-col-item">
            <div class="cart-item-head">
              <div>
                <div class="fw-semibold cart-item-name">${item.name}</div>
                <small class="text-muted cart-item-barcode">${item.barcode}</small>
                <div class="cart-item-type mt-1">${typeBadge}</div>
              </div>
              <button class="btn btn-outline-danger btn-sm remove-item cart-remove-inline" data-id="${item.id}" aria-label="Remove ${item.name}">
                <i class="bi bi-x-lg"></i>
              </button>
            </div>
          </td>
          <td class="cart-col-qty">
            <div class="d-flex align-items-center gap-1 quantity-stepper cart-qty-stepper">
              <button class="btn btn-light btn-sm qty-btn" data-id="${item.id}" data-action="decrease">-</button>
              <input
                type="number"
                class="form-control form-control-sm cart-qty-input"
                data-id="${item.id}"
                value="${item.qty}"
                min="1"
                max="${availableStock}"
                inputmode="numeric"
                aria-label="Quantity for ${item.name}"
              >
              <button class="btn btn-light btn-sm qty-btn" data-id="${item.id}" data-action="increase">+</button>
            </div>
          </td>
          <td class="cart-col-price">${compactPeso(item.price)}</td>
          <td class="cart-col-total">${compactPeso(item.price * item.qty)}</td>
        </tr>`;
      }).join('');
      cartTable.innerHTML = `<thead><tr><th class="cart-col-item">Item</th><th class="cart-col-qty">Qty</th><th class="cart-col-price">Price</th><th class="cart-col-total">Total</th></tr></thead><tbody>${rows}</tbody>`;
    }
    updateSummary();
    persistCart();
  };

  const refreshSalesView = () => {
    drawProducts(searchInput?.value || '');
    drawCart();
    updateSalesHeader();
    drawSalesHistory();
  };

  searchInput?.addEventListener('input', (event) => drawProducts(event.target.value));

  categoryList?.addEventListener('click', (event) => {
    const button = event.target.closest('.sales-category-btn');
    if (!button) return;
    activeCategory = button.dataset.category || 'all';
    renderCategoryRail();
    drawProducts(searchInput?.value || '');
  });

  productGrid?.addEventListener('click', (event) => {
    const addButton = event.target.closest('.add-cart-btn');
    if (!addButton) return;

    const product = getProductById(addButton.dataset.id);
    if (!product) return;

    const existingItem = cart.find((item) => getSalesProductKey(item) === getSalesProductKey(product));
    const totalStock = getTotalStockForSalesProduct(product);
    if (existingItem) {
      if (existingItem.qty >= totalStock) {
        showToast(`Only ${totalStock} units of ${product.name} are currently in stock.`, 'warning');
        return;
      }
      existingItem.qty += 1;
    } else {
      cart = [...cart, { ...product, qty: 1, totalStock }];
    }

    refreshSalesView();
    showToast(`${product.name} added to cart.`, 'success');
  });

  cartTable?.addEventListener('click', (event) => {
    const qtyButton = event.target.closest('.qty-btn');
    if (qtyButton) {
      const productId = Number(qtyButton.dataset.id);
      const action = qtyButton.dataset.action;
      const cartItem = cart.find((item) => item.id === productId);
      const product = getProductById(productId);
      if (!cartItem || !product) return;

      const availableStock = getTotalStockForSalesProduct(cartItem);
      if (action === 'increase') {
        if (cartItem.qty >= availableStock) {
          showToast(`You already reached the available stock for ${product.name}.`, 'warning');
          return;
        }
        cartItem.qty += 1;
      }

      if (action === 'decrease') {
        if (cartItem.qty === 1) {
          cart = cart.filter((item) => item.id !== productId);
        } else {
          cartItem.qty -= 1;
        }
      }

      refreshSalesView();
      return;
    }

    const removeButton = event.target.closest('.remove-item');
    if (!removeButton) return;

    const productId = Number(removeButton.dataset.id);
    const removedItem = cart.find((item) => item.id === productId);
    cart = cart.filter((item) => item.id !== productId);
    refreshSalesView();

    if (removedItem) {
      showToast(`${removedItem.name} removed from cart.`, 'warning');
    }
  });

  salesHistoryList?.addEventListener('click', (event) => {
    const viewButton = event.target.closest('.view-transaction-btn');
    if (!viewButton) return;
    const transaction = dataStore.transactions.find((entry) => entry.id === viewButton.dataset.transactionId);
    openTransactionReceipt(transaction);
  });

  cartTable?.addEventListener('change', (event) => {
    const qtyInput = event.target.closest('.cart-qty-input');
    if (!qtyInput) return;

    const productId = Number(qtyInput.dataset.id);
    const cartItem = cart.find((item) => item.id === productId);
    const product = getProductById(productId);
    if (!cartItem || !product) return;

    const requestedQty = Number(qtyInput.value);
    if (!Number.isFinite(requestedQty) || requestedQty < 1) {
      qtyInput.value = cartItem.qty;
      showToast('Quantity must be at least 1.', 'warning');
      return;
    }

    const availableStock = getTotalStockForSalesProduct(cartItem);
    if (requestedQty > availableStock) {
      cartItem.qty = availableStock;
      refreshSalesView();
      showToast(`Only ${availableStock} units of ${product.name} are available.`, 'warning');
      return;
    }

    cartItem.qty = requestedQty;
    refreshSalesView();
  });

  // Payment method toggle
  document.querySelectorAll('input[name="paymentMethod"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
      const method = e.target.value;
      document.getElementById('cashSection').style.display = method === 'cash' ? 'block' : 'none';
      document.getElementById('onlineSection').style.display = method === 'online' ? 'block' : 'none';
      updateSummary();
    });
  });

  // Online confirm
  document.getElementById('confirmOnlineBtn')?.addEventListener('click', generateReceipt);

  // Cash payment input
  paymentInput?.addEventListener('input', updateSummary);

  document.getElementById('clearCartBtn')?.addEventListener('click', () => {
    cart = [];
    refreshSalesView();
    showToast('Cart cleared.', 'warning');
  });

  document.getElementById('generateReceiptBtn')?.addEventListener('click', generateReceipt);
  document.getElementById('printReceiptBtn')?.addEventListener('click', () => {
    const receiptBody = buildReceiptBodyHtml();
    if (!receiptBody) {
      showToast('Generate a receipt first before printing.', 'warning');
      return;
    }
    openPrintDocument('PharmaSys Receipt', receiptBody);
  });

  function legacyGenerateReceipt() {
    const { subtotal, discount, total } = getSalesTotals();
    if (!cart.length) return showToast('Add at least one product before generating a receipt.', 'danger');
    const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value;
    if (paymentMethod === 'cash') {
      const payment = Number(paymentInput?.value || 0);
      if (payment < total) return showToast('Payment amount is not enough for this sale.', 'danger');
    }

    const unavailableItem = cart.find((item) => getTotalStockForSalesProduct(item) < item.qty);
    if (unavailableItem) {
      const totalAvailable = getTotalStockForSalesProduct(unavailableItem);
      return showToast(`${unavailableItem.name} only has ${totalAvailable} unit${totalAvailable === 1 ? '' : 's'} left.`, 'danger');
    }

    const rxItems = cart.some((item) => item.type === 'RX');
    const payment = paymentMethod === 'cash' ? Number(paymentInput?.value || 0) : total;
    const change = paymentMethod === 'cash' ? Math.max(payment - total, 0) : 0;
    const createdAt = new Date().toISOString();
    const receiptId = `TXN-${createDateKey(createdAt).replace(/-/g, '')}-${String(Date.now()).slice(-6)}`;

    const deductionMap = {};
    for (const cartItem of cart) {
      const batchesForBarcode = getSalesProductBatches(cartItem);
      let qtyRemaining = cartItem.qty;
      for (const batch of batchesForBarcode) {
        if (qtyRemaining <= 0) break;
        const deductFromBatch = Math.min(qtyRemaining, batch.stock);
        deductionMap[batch.id] = (deductionMap[batch.id] || 0) + deductFromBatch;
        qtyRemaining -= deductFromBatch;
      }
    }

    dataStore.products = dataStore.products.map((product) => {
      const deduction = deductionMap[product.id] || 0;
      if (deduction === 0) return product;
      return { ...product, stock: Math.max(0, product.stock - deduction) };
    });

    const completedTransaction = normalizeTransaction({
      id: receiptId,
      createdAt,
      items: cart.map((item) => ({
        productId: item.id,
        name: item.name,
        type: item.type,
        qty: item.qty,
        price: item.price
      })),
      subtotal,
      discount,
      total,
      paymentMethod,
      payment,
      change
    }, receiptId);

    dataStore.transactions = [completedTransaction, ...dataStore.transactions];
    addNotification('Sale completed', `${receiptId} was processed for ${peso(total)}.`, 'success');
    recordAudit('Sale completed', {
      module: 'Sales',
      details: `${receiptId} processed ${completedTransaction.items.length} item(s) for ${peso(total)} via ${paymentMethod.toUpperCase()}.`,
      level: 'success'
    });

    receiptItems.forEach((item) => {
      const remainingStock = getTotalStockForSalesProduct(item);
      if (remainingStock <= 8) {
        addNotification('Critical stock alert', `${item.name} is down to ${remainingStock} units.`, 'danger');
      } else if (remainingStock <= 20) {
        addNotification('Low stock warning', `${item.name} now has ${remainingStock} units remaining.`, 'warning');
      }
    });

    saveDataStore();
    document.getElementById('receiptContent').innerHTML = renderReceiptHtml({
      receiptId,
      createdAt,
      items: cart,
      subtotal,
      total,
      paymentMethod,
      payment,
      change: Math.max(payment - total, 0),
      rxNote: rxItems ? '<div class="alert alert-warning border-0 rounded-3 mt-2 mb-0 small"><i class="bi bi-exclamation-triangle me-1"></i>RX items dispensed - prescription verified.</div>' : ''
    });
    new bootstrap.Modal(document.getElementById('receiptModal')).show();
    cart = [];
    if (paymentInput) paymentInput.value = '';
    refreshSalesView();
  }

  function generateReceipt() {
    const { subtotal, discount, total } = getSalesTotals();
    if (!cart.length) return showToast('Add at least one product before generating a receipt.', 'danger');

    const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value;
    if (paymentMethod === 'cash') {
      const paymentAmount = Number(paymentInput?.value || 0);
      if (paymentAmount < total) return showToast('Payment amount is not enough for this sale.', 'danger');
    }

    const unavailableItem = cart.find((item) => getTotalStockForSalesProduct(item) < item.qty);
    if (unavailableItem) {
      const totalAvailable = getTotalStockForSalesProduct(unavailableItem);
      return showToast(`${unavailableItem.name} only has ${totalAvailable} unit${totalAvailable === 1 ? '' : 's'} left.`, 'danger');
    }

    const hasRxItems = cart.some((item) => item.type === 'RX');
    const payment = paymentMethod === 'cash' ? Number(paymentInput?.value || 0) : total;
    const change = paymentMethod === 'cash' ? Math.max(payment - total, 0) : 0;
    const createdAt = new Date().toISOString();
    const receiptId = `TXN-${createDateKey(createdAt).replace(/-/g, '')}-${String(Date.now()).slice(-6)}`;
    const receiptItems = cart.map((item) => ({ ...item }));

    const deductionMap = {};
    for (const cartItem of receiptItems) {
      const batchesForBarcode = getSalesProductBatches(cartItem);
      let qtyRemaining = cartItem.qty;
      for (const batch of batchesForBarcode) {
        if (qtyRemaining <= 0) break;
        const deductFromBatch = Math.min(qtyRemaining, batch.stock);
        deductionMap[batch.id] = (deductionMap[batch.id] || 0) + deductFromBatch;
        qtyRemaining -= deductFromBatch;
      }
    }

    dataStore.products = dataStore.products.map((product) => {
      const deduction = deductionMap[product.id] || 0;
      if (deduction === 0) return product;
      return { ...product, stock: Math.max(0, product.stock - deduction) };
    });

    const completedTransaction = normalizeTransaction({
      id: receiptId,
      createdAt,
      items: receiptItems.map((item) => ({
        productId: item.id,
        name: item.name,
        type: item.type,
        qty: item.qty,
        price: item.price
      })),
      subtotal,
      discount,
      total,
      paymentMethod,
      payment,
      change
    }, receiptId);

    dataStore.transactions = [completedTransaction, ...dataStore.transactions];
    
    // Log prescription dispensing
    const rxItems = completedTransaction.items.filter(item => item.type === 'RX');
    if (rxItems.length > 0) {
      const prescriptionEntry = {
        id: `RX-${receiptId}`,
        transactionId: receiptId,
        dispensedAt: createdAt,
        dispensedBy: user?.name || 'Unknown',
        items: rxItems.map(item => ({
          productId: item.productId,
          name: item.name,
          quantity: item.qty,
          price: item.price
        })),
        totalItems: rxItems.reduce((sum, item) => sum + item.qty, 0)
      };
      dataStore.prescriptionLog = [prescriptionEntry, ...dataStore.prescriptionLog];
    }
    
    addNotification('Sale completed', `${receiptId} was processed for ${peso(total)}.`, 'success');
    recordAudit('Sale completed', {
      module: 'Sales',
      details: `${receiptId} processed ${completedTransaction.items.length} item(s) for ${peso(total)} via ${paymentMethod.toUpperCase()}.`,
      level: 'success'
    });

    completedTransaction.items.forEach((item) => {
      const updatedProduct = getProductById(item.productId);
      if (!updatedProduct) return;
      if (updatedProduct.stock <= 8) {
        addNotification('Critical stock alert', `${updatedProduct.name} is down to ${updatedProduct.stock} units.`, 'danger');
      } else if (updatedProduct.stock <= 20) {
        addNotification('Low stock warning', `${updatedProduct.name} now has ${updatedProduct.stock} units remaining.`, 'warning');
      }
    });

    saveDataStore();
    openTransactionReceipt(completedTransaction);
    cart = [];
    if (paymentInput) paymentInput.value = '';
    refreshSalesView();
  }

  renderCategoryRail();
  refreshSalesView();
}


function renderReports() {
  const printReportsBtn = document.getElementById('printReportsBtn');
  const exportReportsBtn = document.getElementById('exportReportsBtn');
  const reportScopeSelect = document.getElementById('reportScopeSelect');
  const selectAllReports = document.getElementById('selectAllReports');
  const reportSelectionSummary = document.getElementById('reportSelectionSummary');
  const reportCards = Array.from(document.querySelectorAll('[data-report-card]'));
  const reportBodies = new Map(reportCards.map((card) => [card.dataset.reportCard, card.querySelector('.card-body')]));
  const reportButtons = Array.from(document.querySelectorAll('[data-report-target]'));
  const reportSelectionInputs = Array.from(document.querySelectorAll('[data-export-report]'));
  const reportSections = Object.fromEntries(getReportSections().map((section) => [section.key, section]));

  const renderReportTable = (tableId, sectionKey) => {
    const table = document.getElementById(tableId);
    const section = reportSections[sectionKey];
    if (!table || !section) return;
    table.innerHTML = `<thead>${section.tableHeadHtml}</thead><tbody>${section.tableBodyHtml}</tbody>`;
  };

  renderReportTable('salesReportTable', 'sales');
  renderReportTable('inventoryReportTable', 'inventory');
  renderReportTable('expirationReportTable', 'expiration');
  renderReportTable('reorderReportTable', 'reorder');
  renderReportTable('userAccessTable', 'users');
  renderReportTable('auditTrailTable', 'audit');

  const getSelectedScope = () => reportScopeSelect?.value || 'none';
  const getSelectedReportKeys = () => reportSelectionInputs
    .filter((input) => input.checked)
    .map((input) => input.value);

  const syncReportSelectionState = () => {
    const selectedKeys = getSelectedReportKeys();
    const totalReports = reportSelectionInputs.length;
    const selectedCount = selectedKeys.length;

    if (reportSelectionSummary) {
      reportSelectionSummary.textContent = selectedCount
        ? `${selectedCount} report${selectedCount === 1 ? '' : 's'} selected for print/export.`
        : 'Select at least one report to print or export.';
    }

    if (selectAllReports) {
      selectAllReports.checked = selectedCount === totalReports;
      selectAllReports.indeterminate = selectedCount > 0 && selectedCount < totalReports;
    }

    if (printReportsBtn) printReportsBtn.disabled = selectedCount === 0;
    if (exportReportsBtn) exportReportsBtn.disabled = selectedCount === 0;
  };

  const setReportScope = (scope, shouldScroll = false) => {
    const nextScope = scope || 'none';
    if (reportScopeSelect) reportScopeSelect.value = nextScope;
    reportCards.forEach((card) => {
      const key = card.dataset.reportCard;
      const body = reportBodies.get(key);
      const shouldShowBody = nextScope === 'all' || (nextScope !== 'none' && key === nextScope);
      body?.classList.toggle('d-none', !shouldShowBody);
      card.classList.toggle('report-card-active', shouldShowBody);
    });
    reportButtons.forEach((button) => {
      button.classList.toggle('active', (button.dataset.reportTarget || '') === nextScope);
    });
    reportCards.forEach((card) => {
      const key = card.dataset.reportCard;
      const button = card.querySelector('.report-open-btn');
      if (!button) return;
      const isOpen = nextScope === 'all' || (nextScope !== 'none' && key === nextScope);
      button.innerHTML = isOpen
        ? '<i class="bi bi-eye-slash me-2"></i>Hide Report'
        : '<i class="bi bi-eye me-2"></i>View Report';
    });

    if (shouldScroll && nextScope !== 'all' && nextScope !== 'none') {
      document.getElementById(`report-card-${nextScope}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  reportButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const scope = button.dataset.reportTarget || 'all';
      const currentScope = getSelectedScope();
      const nextScope = button.classList.contains('report-open-btn') && currentScope === scope ? 'none' : scope;
      setReportScope(nextScope, button.classList.contains('report-open-btn'));
    });
  });

  if (reportScopeSelect) {
    reportScopeSelect.addEventListener('change', () => setReportScope(getSelectedScope()));
  }

  setReportScope(getSelectedScope());
  syncReportSelectionState();

  if (selectAllReports) {
    selectAllReports.addEventListener('change', () => {
      reportSelectionInputs.forEach((input) => {
        input.checked = selectAllReports.checked;
      });
      syncReportSelectionState();
    });
  }

  reportSelectionInputs.forEach((input) => {
    input.addEventListener('change', syncReportSelectionState);
  });

  if (printReportsBtn) {
    printReportsBtn.onclick = () => {
      const selectedKeys = getSelectedReportKeys();
      const scopeMeta = getReportSelectionMeta(selectedKeys);
      if (!scopeMeta) {
        showToast('Select at least one report before printing.', 'warning');
        return;
      }
      recordAudit('Reports printed', {
        module: 'Reports',
        details: `Printed ${scopeMeta.label}.`,
        level: 'info'
      });
      saveDataStore();
      openPrintDocument(scopeMeta.title, buildReportBodyHtml(selectedKeys));
    };
  }

  if (exportReportsBtn) {
    exportReportsBtn.onclick = () => {
      const selectedKeys = getSelectedReportKeys();
      const scopeMeta = getReportSelectionMeta(selectedKeys);
      if (!scopeMeta) {
        showToast('Select at least one report before exporting.', 'warning');
        return;
      }
      const filename = `${scopeMeta.filenameBase}-${createDateKey()}.html`;
      recordAudit('Reports exported', {
        module: 'Reports',
        details: `Exported ${scopeMeta.label} as ${filename}.`,
        level: 'success'
      });
      saveDataStore();
      downloadTextFile(filename, buildPrintableDocument(scopeMeta.title, buildReportBodyHtml(selectedKeys)), 'text/html;charset=utf-8');
      showToast(`Exported ${scopeMeta.label} as ${filename}.`, 'success');
    };
  }
}

function initLogin() {
  const form = document.getElementById('loginForm');
  if (!form) return;
  const usernameInput = document.getElementById('username');
  const resetForm = document.getElementById('forgotPasswordForm');
  const resetIdentityInput = document.getElementById('resetIdentity');
  const resetModalElement = document.getElementById('forgotPasswordModal');
  const resetModal = resetModalElement ? bootstrap.Modal.getOrCreateInstance(resetModalElement) : null;

  resetModalElement?.addEventListener('show.bs.modal', () => {
    if (!resetIdentityInput) return;
    const username = usernameInput?.value.trim();
    resetIdentityInput.value = username || '';
  });

  resetForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const identity = resetIdentityInput?.value.trim();
    if (!identity) {
      showToast('Enter your username or email to continue.', 'warning');
      return;
    }

    const managedAccount = dataStore.users.find((account) => {
      const lookup = identity.toLowerCase();
      return account.username.toLowerCase() === lookup
        || account.email.toLowerCase() === lookup
        || account.name.toLowerCase() === lookup;
    });

    recordAudit('Password reset requested', {
      module: 'Authentication',
      details: `Password reset instructions were requested for ${managedAccount?.name || identity}.`,
      level: 'warning',
      actorName: managedAccount?.name || identity,
      actorRole: managedAccount?.role || 'system'
    });
    saveDataStore();
    resetModal?.hide();
    resetForm.reset();
    showToast(`Demo reset instructions sent for ${identity}. Use any password to sign in.`, 'success');
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const overlay = document.getElementById('loadingOverlay');
    const identity = usernameInput?.value.trim() || 'Admin User';
    const lookup = identity.toLowerCase();
    const managedAccount = dataStore.users.find((account) =>
      account.username.toLowerCase() === lookup
      || account.email.toLowerCase() === lookup
      || account.name.toLowerCase() === lookup
    );

    if (managedAccount?.status === 'Inactive') {
      recordAudit('Login blocked', {
        module: 'Authentication',
        details: `Login attempt blocked for inactive account ${managedAccount.name}.`,
        level: 'danger',
        actorName: managedAccount.name,
        actorRole: managedAccount.role,
        actorId: managedAccount.id
      });
      saveDataStore();
      showToast('This account is inactive. Contact an admin to restore access.', 'danger');
      return;
    }

    if (!managedAccount || managedAccount.role !== 'admin') {
      showToast('Only the admin account can sign in here.', 'danger');
      return;
    }

    const role = 'admin';
    const displayName = managedAccount.name;

    if (managedAccount) {
      const lastLogin = new Date().toISOString();
      dataStore.users = dataStore.users.map((account) => account.id === managedAccount.id ? {
        ...account,
        status: 'Active',
        lastLogin
      } : account);
      localStorage.setItem(STORAGE_KEYS.sessionUserId, managedAccount.id);
      localStorage.setItem('pharmacyUser', managedAccount.name);
      localStorage.setItem('pharmacyRole', managedAccount.role);
      recordAudit('Managed account login', {
        module: 'Authentication',
        details: `${managedAccount.name} signed in to the ${formatRoleLabel(managedAccount.role)} dashboard.`,
        level: 'success',
        actorName: managedAccount.name,
        actorRole: managedAccount.role,
        actorId: managedAccount.id
      });
    } else {
      localStorage.removeItem(STORAGE_KEYS.sessionUserId);
      localStorage.setItem('pharmacyUser', identity);
      localStorage.setItem('pharmacyRole', role);
      recordAudit('Demo login', {
        module: 'Authentication',
        details: `${displayName} signed in using the ${formatRoleLabel(role)} demo access path.`,
        level: 'success',
        actorName: displayName,
        actorRole: role
      });
    }

    saveDataStore();
    overlay?.classList.add('active');
    setTimeout(() => {
      window.location.href = routes[role];
    }, 1200);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initLogin();
  renderShell();
  const page = document.documentElement.dataset.page;
  if (page === 'admin-dashboard') renderAdmin();
  if (page === 'pharmacist-dashboard') renderPharmacist();
  if (page === 'staff-dashboard') renderStaff();
  if (page === 'products') renderProducts();
  if (page === 'inventory') renderInventory();
  if (page === 'sales') renderSales();
  if (page === 'reports') renderReports();
  applyRoleRestrictions();

});
