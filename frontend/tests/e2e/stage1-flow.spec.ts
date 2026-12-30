import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.ORP_SCREENSHOT_DIR || '';

async function maybeShot(page: import('@playwright/test').Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SHOT_DIR, name), fullPage: true });
}

test('Stage 1 end-to-end dispatch flow (English LTR & Arabic RTL)', async ({ page }, testInfo) => {
  const isArabic = testInfo.project.name === 'chromium-ar';
  const langTag = isArabic ? 'ar' : 'en';
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      // Ignore offline OpenStreetMap tile fetch errors when sandboxed/offline
      if (txt.includes('tile.openstreetmap.org') || txt.includes('ERR_NAME_NOT_RESOLVED') || txt.includes('net::ERR_')) {
        return;
      }
      consoleErrors.push(txt);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/login');
  if (isArabic) {
    await page.getByRole('button', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  } else {
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  }
  await maybeShot(page, `${langTag}-01-login.png`);

  // Sign in as dual-role user
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.attention-card').first()).toBeVisible();
  await maybeShot(page, `${langTag}-02-overview.png`);

  // Check zero horizontal overflow on Overview
  const overflowOverview = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(overflowOverview).toBe(false);

  // Orders list
  await page.locator('.rail-link', { hasText: isArabic ? 'الطلبات' : 'Orders' }).click();
  await expect(page.locator('table.data-table tbody tr').first()).toBeVisible();
  await maybeShot(page, `${langTag}-03-orders.png`);

  // Import Wizard
  await page.locator('.rail-link', { hasText: isArabic ? 'الاستيراد' : 'Imports' }).click();
  await expect(page.locator('table.data-table tbody tr').first()).toBeVisible();
  await maybeShot(page, `${langTag}-04-imports.png`);

  // Navigate to Fleet & Depots -> Daily Overrides
  await page.locator('.rail-link', { hasText: isArabic ? 'الأسطول والمستودعات' : 'Fleet & Depots' }).click();
  await page.getByRole('tab', { name: isArabic ? /التعديلات اليومية/ : /Daily Overrides/ }).click();
  await expect(page.getByText(/inherited|موروث/i)).toBeVisible();
  await maybeShot(page, `${langTag}-05-fleet-overrides.png`);

  // Navigate to Planning Workbench (defaults to run-partial-01 v2)
  await page.locator('.rail-link', { hasText: isArabic ? 'التخطيط' : 'Planning' }).click();
  await expect(page.getByTestId('status-dim-job')).toBeVisible();
  await expect(page.getByTestId('status-dim-solver')).toBeVisible();
  await expect(page.getByTestId('status-dim-verification')).toBeVisible();
  await expect(page.getByTestId('status-dim-approval')).toBeVisible();
  await page.waitForTimeout(300);
  await maybeShot(page, `${langTag}-06-planning-map.png`);

  const overflowPlanning = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(overflowPlanning).toBe(false);

  // Inspect Unassigned Orders & local diagnostic notice
  await page.getByRole('tab', { name: isArabic ? /الطلبات غير المُعيّنة/ : /Unassigned Orders/ }).click();
  await expect(page.getByTestId('local-diagnostic-warning')).toBeVisible();
  await maybeShot(page, `${langTag}-07-planning-unassigned.png`);
  const notes = page.locator('[data-testid^="unassigned-note-"]');
  for (const note of await notes.all()) await note.fill('Reviewed and deferred by dispatcher');
  await page.getByTestId('save-unassigned-resolutions').click();
  await expect(page.getByTestId('unassigned-resolved-badge')).toBeVisible();

  // Compare tab (What-if KPI delta comparison)
  await page.getByRole('tab', { name: isArabic ? /مقارنة ماذا لو/ : /What-if Comparison/ }).click();
  await expect(page.locator('table.data-table').nth(1)).toBeVisible();
  await maybeShot(page, `${langTag}-08-planning-compare.png`);

  // Approve exact version & verify export unlocks
  await page.getByRole('tab', { name: isArabic ? /الاعتماد والتصدير/ : /Approval & Export/ }).click();
  await expect(page.getByTestId('approve-version-btn')).toBeEnabled();
  await expect(page.getByTestId('export-pdf-btn')).toBeDisabled();
  await page.getByTestId('approve-version-btn').click();
  await expect(page.getByTestId('export-pdf-btn')).toBeEnabled();

  // Check SUPERSEDED v1 still blocks export
  await page.getByRole('button', { name: /v1/ }).click();
  await expect(page.getByTestId('superseded-banner')).toBeVisible();
  await expect(page.getByTestId('export-pdf-btn')).toBeDisabled();

  // Switch back to approved v2, create an edited version (v3), verify MANDATORY stop is locked, approval & export are disabled while verification is PENDING, and v2 is now SUPERSEDED
  await page.getByRole('button', { name: /v2/ }).click();
  await page.getByTestId('edit-plan-version-btn').click();
  await expect(page.getByTestId('edit-exclude-order-ORD-1001')).toBeDisabled();
  await expect(page.getByTestId('edit-exclude-order-ORD-1004')).toBeEnabled();
  await page.locator('#edit-version-note').fill('Dispatcher manual edit');
  await page.getByTestId('submit-edit-version-btn').click();
  await expect(page.getByTestId('status-dim-verification')).toContainText(/PENDING|قيد الانتظار/i);
  await expect(page.getByTestId('verification-pending-banner')).toBeVisible();
  await expect(page.getByTestId('kpi-distance-pending-tag')).toBeVisible();
  await expect(page.getByTestId('kpi-duration-pending-tag')).toBeVisible();
  await expect(page.getByTestId('approve-version-btn')).toBeDisabled();
  await expect(page.getByTestId('export-pdf-btn')).toBeDisabled();
  await page.getByRole('button', { name: /v2/ }).click();
  await expect(page.getByTestId('superseded-banner')).toBeVisible();
  await expect(page.getByTestId('export-pdf-btn')).toBeDisabled();

  // Company Settings
  await page.locator('.rail-link', { hasText: isArabic ? 'إعدادات الشركة' : 'Company Settings' }).click();
  await expect(page.getByRole('tab', { name: isArabic ? /الملف والافتراضيات/ : /Profile & Defaults/ })).toBeVisible();
  await maybeShot(page, `${langTag}-09-settings.png`);

  // Stage 2 placeholders stay clean
  await page.locator('.rail-link', { hasText: isArabic ? 'التنفيذ' : 'Execution' }).click();
  await expect(page.getByText(/Stage 2|المرحلة 2/).first()).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
