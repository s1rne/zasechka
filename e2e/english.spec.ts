import { test, expect } from '@playwright/test'

test.use({ locale: 'en-US' })

test('Russian by default, English on request', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Засечка', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('heading', { name: 'Zasechka', exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/en-welcome.png' })
  await page.goto('./#/check')
  await expect(page.locator('h1')).not.toHaveText('Проверить запись')
  await page.goto('./#/about')
  await page.screenshot({ path: 'test-results/shots/en-about.png', fullPage: true })
})
