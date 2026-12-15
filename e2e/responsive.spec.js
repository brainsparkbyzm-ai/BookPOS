import { test, expect } from '@playwright/test';

const viewports = [
  { width: 320, height: 740, label: 'small-phone' },
  { width: 360, height: 780, label: 'phone-360' },
  { width: 390, height: 844, label: 'phone-390' },
  { width: 430, height: 932, label: 'large-phone' },
  { width: 600, height: 900, label: 'small-tablet' },
  { width: 768, height: 1024, label: 'tablet-portrait' },
  { width: 1024, height: 768, label: 'tablet-landscape' },
  { width: 1280, height: 800, label: 'desktop-1280' },
  { width: 1440, height: 900, label: 'desktop-1440' },
  { width: 1920, height: 1080, label: 'desktop-wide' }
];

const workspaces = [
  'dashboard', 'pos', 'sales', 'returns', 'books', 'customers',
  'suppliers', 'expenses', 'reports', 'ledger', 'accounting',
  'users', 'settings'
];

async function createFirstRunStore(page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Create your owner account' })).toBeVisible();

  await page.locator('input[name="name"]').fill('Responsive Test Owner');
  await page.locator('input[name="username"]').fill('responsive-owner');
  await page.locator('input[name="password"]').fill('BookPOS-responsive-test-2026!');
  await page.locator('input[name="confirm"]').fill('BookPOS-responsive-test-2026!');
  await page.locator('#authSubmit').click();

  await expect(page.locator('#storeProfileSetupOverlay')).toBeVisible();
  const logo = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    'base64'
  );
  await page.locator('#storeSetupLogo').setInputFiles({
    name: 'bookpos-test-logo.png',
    mimeType: 'image/png',
    buffer: logo
  });
  await page.locator('#storeProfileSetupForm input[name="shopName"]').fill('Responsive Book Store');
  await page.locator('#storeProfileSetupForm input[name="businessOwner"]').fill('Responsive Test Owner');
  await page.locator('#storeProfileSetupForm input[name="phone"]').fill('+923001234567');
  await page.locator('#storeProfileSetupForm input[name="address"]').fill('Test Market, Islamabad');
  await page.locator('#storeProfileSetupForm button[type="submit"]').click();
  await expect(page.locator('.workspace-main.workspace-overview')).toBeVisible();
}

async function seedLongTestRecords(page) {
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('bookpos_database', 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    const now = new Date();
    const date = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0')
    ].join('-');

    const longName = 'Premium Illustrated International Reference Book With Extended Edition and Multilingual Study Notes';
    const books = Array.from({ length: 8 }, (_, index) => ({
      id: `E2E-BOOK-${index + 1}`,
      name: `${longName} ${index + 1}`,
      category: index % 2 ? 'Stationery and Supplies' : 'Books',
      brand: 'BookPOS Test Publisher',
      author: 'Automated Layout Test',
      isbn: `97800000000${index}`,
      barcode: `89000000000${index}`,
      unit: 'piece',
      rack: 'LONG-RACK-LOCATION-TEST',
      cost: 500 + index,
      price: 850 + index,
      stock: 25 + index,
      code: `TEST-CODE-${index + 1}`,
      updatedAt: now.toISOString()
    }));

    const sales = Array.from({ length: 5 }, (_, index) => ({
      id: `E2E-SALE-${index + 1}`,
      invoice: `INV-RESPONSIVE-TEST-LONG-INVOICE-${index + 1}`,
      date,
      time: '10:30:00',
      cashierId: 'E2E-OWNER',
      cashierName: 'Responsive Test Owner',
      customerId: 'E2E-CUSTOMER-1',
      customerName: 'International Customer With A Long Business Name',
      items: [{
        bookId: books[index].id,
        name: books[index].name,
        qty: index + 1,
        price: books[index].price,
        cost: books[index].cost
      }],
      subtotal: books[index].price * (index + 1),
      discount: 0,
      tax: 0,
      total: books[index].price * (index + 1),
      cost: books[index].cost * (index + 1),
      profit: (books[index].price - books[index].cost) * (index + 1),
      paymentMethod: 'Cash',
      paymentStatus: 'paid',
      amountPaid: books[index].price * (index + 1),
      amountTendered: books[index].price * (index + 1),
      changeDue: 0,
      balanceDue: 0
    }));

    const customers = [{
      id: 'E2E-CUSTOMER-1',
      name: 'International Customer With A Long Business Name',
      phone: '+923001234567',
      email: 'responsive-customer@example.test',
      address: 'Long Business Address, Main Market, Islamabad',
      createdAt: now.toISOString()
    }];
    const suppliers = [{
      id: 'E2E-SUPPLIER-1',
      name: 'International Books and Stationery Wholesale Distribution Company',
      phone: '+923001112233',
      email: 'responsive-supplier@example.test',
      address: 'Wholesale Market, Islamabad',
      createdAt: now.toISOString()
    }];
    const expenses = [{
      id: 'E2E-EXPENSE-1',
      date,
      category: 'Store utilities and operating expenses',
      amount: 1250,
      paymentMethod: 'Cash',
      note: 'Responsive layout fixture'
    }];
    const purchases = [{
      id: 'E2E-PURCHASE-1',
      date,
      supplierId: suppliers[0].id,
      supplierName: suppliers[0].name,
      items: [{ bookId: books[0].id, name: books[0].name, qty: 2, unitCost: books[0].cost }],
      qty: 2,
      unitCost: books[0].cost,
      total: books[0].cost * 2,
      amountPaid: 0,
      balanceDue: books[0].cost * 2
    }];
    const returns = [{
      id: 'E2E-RETURN-1',
      date,
      saleId: sales[0].id,
      customerId: customers[0].id,
      customerName: customers[0].name,
      total: 20,
      tax: 0,
      cost: 10,
      items: [{ bookId: books[0].id, name: books[0].name, qty: 1, price: 20, cost: 10 }]
    }];

    const tx = db.transaction(
      ['books', 'sales', 'customers', 'suppliers', 'expenses', 'purchases', 'returns'],
      'readwrite'
    );
    for (const [store, rows] of Object.entries({
      books, sales, customers, suppliers, expenses, purchases, returns
    })) {
      const objectStore = tx.objectStore(store);
      for (const row of rows) objectStore.put(row);
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Test fixture seed aborted'));
    });
    db.close();
  });
}

async function openWorkspace(page, view, programmatic = false) {
  const sidebar = page.locator('#mainSidebar');
  if (await sidebar.evaluate(element => element.classList.contains('sidebar-off'))) {
    await page.locator('#sidebarHamburger').click();
    await expect(sidebar).not.toHaveClass(/sidebar-off/);
  }
  const link = page.locator(`#mainSidebar [data-view="${view}"]`);
  if (programmatic) {
    await link.evaluate(element => element.click());
  } else {
    await link.click();
  }
  await expect(page.locator('.workspace-main')).toBeVisible();
  await expect(page.locator('.page-content h2, .page-content h3').first()).toBeVisible();
}

async function measureHorizontalOverflow(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth || window.innerWidth;
    const documentWidth = Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth
    );
    const offenders = [...document.querySelectorAll('#app *')]
      .filter(element => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        if (style.display === 'none' || style.visibility === 'hidden' || rect.width < 1 || rect.height < 1) return false;
        if (element.closest('.sidebar.sidebar-off')) return false;
        if (element.closest('.table-wrap')) return false;
        if (element.classList.contains('sidebar-backdrop')) return false;
        return rect.left < -1 || rect.right > width + 1;
      })
      .slice(0, 12)
      .map(element => ({
        selector: element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') +
          (element.className && typeof element.className === 'string' ? '.' + element.className.trim().split(/\s+/).slice(0, 2).join('.') : ''),
        left: Math.round(element.getBoundingClientRect().left),
        right: Math.round(element.getBoundingClientRect().right),
        width: Math.round(element.getBoundingClientRect().width)
      }));
    const inspectBox = (element, label) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { label, className: typeof element.className === 'string' ? element.className : '',
        left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width),
        clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, overflowX: style.overflowX, display: style.display };
    };
    const keyBoxes = [['html', document.documentElement], ['body', document.body], ['app', document.querySelector('#app')],
      ['workspace', document.querySelector('.workspace-main')], ['header', document.querySelector('.app-header')],
      ['header-actions', document.querySelector('.header-actions')], ['page-content', document.querySelector('.page-content')]]
      .map(([label, element]) => inspectBox(element, label));
    const overflowContainers = [...document.querySelectorAll('#app *')]
      .filter(element => element.scrollWidth > element.clientWidth + 1)
      .filter(element => !element.closest('.sidebar.sidebar-off'))
      .map(element => inspectBox(element, element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') +
        (typeof element.className === 'string' && element.className ? '.' + element.className.trim().split(/\s+/).slice(0, 2).join('.') : '')))
      .slice(0, 20);
    return { width, documentWidth, offenders, keyBoxes, overflowContainers };
  });
}

test('first-run setup and every workspace remain aligned from small phones to wide desktops', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await createFirstRunStore(page);
  await seedLongTestRecords(page);
  await page.reload();
  await expect(page.locator('.workspace-main.workspace-overview')).toBeVisible();

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expect(page.locator('.workspace-main')).toBeVisible();

    for (const view of workspaces) {
      await openWorkspace(page, view);
      await page.waitForTimeout(50);

      const overflow = await measureHorizontalOverflow(page);
      expect(
        overflow.documentWidth,
        `${viewport.label} / ${view}: document width ${overflow.documentWidth} exceeds viewport ${overflow.width}; offenders=${JSON.stringify(overflow.offenders)}; keyBoxes=${JSON.stringify(overflow.keyBoxes)}; overflowContainers=${JSON.stringify(overflow.overflowContainers)}`
      ).toBeLessThanOrEqual(overflow.width + 1);

      expect(
        overflow.offenders,
        `${viewport.label} / ${view}: visible elements outside the viewport: ${JSON.stringify(overflow.offenders)}`
      ).toEqual([]);

      if (view === 'pos' && viewport.width <= 760) {
        const input = page.locator('#customerName');
        const metrics = await input.evaluate(element => ({
          height: Math.round(element.getBoundingClientRect().height),
          fontSize: Number.parseFloat(getComputedStyle(element).fontSize)
        }));
        expect(metrics.height, `${viewport.label}: customer input should be easy to tap`).toBeGreaterThanOrEqual(40);
        expect(metrics.fontSize, `${viewport.label}: prevent automatic mobile input zoom`).toBeGreaterThanOrEqual(16);
      }

      if (view === 'pos') {
        await expect(page.locator('#finish')).toBeVisible();
      }
    }
  }

  // Verify all workspaces in dark mode at phone, tablet and desktop widths.
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
    localStorage.setItem('bookpos.theme', 'light');
  });
  for (const viewport of viewports.filter(item => [360, 768, 1440].includes(item.width))) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const sidebar = page.locator('#mainSidebar');
    const closeSidebar = async () => {
      if (await sidebar.evaluate(element => !element.classList.contains('sidebar-off'))) {
        if (viewport.width <= 760) {
          await page.locator('#sidebarBackdrop').click({ position: { x: viewport.width - 8, y: 80 } });
        } else {
          await page.locator('#sidebarHamburger').click();
        }
        await expect(sidebar).toHaveClass(/sidebar-off/);
      }
    };
    await closeSidebar();
    await page.locator('#themeToggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    for (const view of workspaces) {
      await openWorkspace(page, view, true);
      await page.waitForTimeout(280);
      const overflow = await measureHorizontalOverflow(page);
      expect(overflow.documentWidth, 'dark theme viewport overflow').toBeLessThanOrEqual(overflow.width + 1);
      expect(overflow.offenders, 'dark theme element overflow').toEqual([]);
    }
    await closeSidebar();
    await page.locator('#themeToggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  }

  // Existing Administrator approval is required to create a staff login.
  const ownerTestPassword = ['BookPOS','responsive','test','2026!'].join('-');
  const cashierTestPassword = ['BookPOS','cashier','test','2026!'].join('-');
  await page.locator('#logout').click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.locator('#showAddAccount').click();
  await expect(page.locator('#newLoginAccount')).toBeVisible();
  await page.locator('#newLoginAccount [name="newName"]').fill('Responsive Test Cashier');
  await page.locator('#newLoginAccount [name="newUsername"]').fill('responsive-cashier');
  await page.locator('#newLoginAccount [name="newRole"]').selectOption('cashier');
  await page.locator('#newLoginAccount [name="newPassword"]').fill(cashierTestPassword);
  await page.locator('#newLoginAccount [name="newConfirmPassword"]').fill(cashierTestPassword);
  await page.locator('#newLoginAccount [name="adminUsername"]').fill('responsive-owner');
  await page.locator('#newLoginAccount [name="adminPassword"]').fill(ownerTestPassword);
  await page.locator('#createLoginAccount').click();
  await expect(page.locator('#loginAccountStatus')).toContainText('created as Cashier');
  await expect(page.locator('#newLoginAccount')).toBeHidden();
  await page.locator('#authForm input[name="password"]').fill(cashierTestPassword);
  await page.locator('#authSubmit').click();
  await expect(page.locator('.workspace-main.workspace-overview')).toBeVisible();
  await expect(page.locator('#mainSidebar [data-view="users"]')).toHaveCount(0);
  await expect(page.locator('#mainSidebar [data-view="settings"]')).toHaveCount(0);
  // Return to the Owner account before testing owner recovery.
  await page.locator('#logout').click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.locator('#loginUsername').fill('responsive-owner');
  await page.locator('#authForm input[name="password"]').fill(ownerTestPassword);
  await page.locator('#authSubmit').click();
  await expect(page.locator('.workspace-main.workspace-overview')).toBeVisible();
  await page.locator('#logout').click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.locator('#recoverLocalAccess')).toBeVisible();

  page.on('dialog', async dialog => {
    if (dialog.type === 'confirm') {
      await dialog.accept();
    } else if (dialog.type === 'prompt') {
      await dialog.accept('RECOVER BOOKPOS');
    } else {
      await dialog.accept();
    }
  });
  await page.locator('#recoverLocalAccess').click();
  await expect(page.getByRole('heading', { name: 'Create your owner account' })).toBeVisible();

  const preservedCounts = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('bookpos_database', 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const counts = {};
    for (const store of ['books', 'sales', 'customers', 'suppliers', 'expenses', 'purchases', 'returns']) {
      counts[store] = await new Promise((resolve, reject) => {
        const request = db.transaction(store, 'readonly').objectStore(store).count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    counts.users = await new Promise((resolve, reject) => {
      const request = db.transaction('users', 'readonly').objectStore('users').count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return counts;
  });
  expect(preservedCounts).toMatchObject({
    books: 8, sales: 5, customers: 1, suppliers: 1,
    expenses: 1, purchases: 1, returns: 1, users: 0
  });

  await page.locator('input[name="name"]').fill('Recovered Test Owner');
  await page.locator('input[name="username"]').fill('recovered-owner');
  await page.locator('input[name="password"]').fill('BookPOS-recovered-test-2026!');
  await page.locator('input[name="confirm"]').fill('BookPOS-recovered-test-2026!');
  await page.locator('#authSubmit').click();
  await expect(page.locator('.workspace-main.workspace-overview')).toBeVisible();

  const recoveredAdmin = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('bookpos_database', 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const user = await new Promise((resolve, reject) => {
      const request = db.transaction('users', 'readonly').objectStore('users').getAll();
      request.onsuccess = () => resolve(request.result[0]);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return user && { username: user.username, role: user.role, active: user.active };
  });
  expect(recoveredAdmin).toMatchObject({
    username: 'recovered-owner', role: 'admin', active: true
  });
});
