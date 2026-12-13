import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

async function checkA11y(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(violations.map((v) => [v.id, v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary])])).toEqual(
    [],
  )
}

test.beforeEach(async ({ page }) => {
  if (!process.env.AG_REVIEW_TOKEN) throw new Error('Set AG_REVIEW_TOKEN for the local test instance')
  await page.goto('/')
  await page.getByLabel('Reviewer token').fill(process.env.AG_REVIEW_TOKEN)
  await page.getByText('Open dashboard').click()
  await expect(page.getByText('Connected')).toBeVisible()
})

for (const width of [1280, 390, 320, 640, 768]) {
  test('responsive dashboard ' + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light', reducedMotion: 'reduce' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await checkA11y(page)
    await page.screenshot({ path: testInfo.outputPath('dashboard.png') })
    await page.getByText('+ Simulate request').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await checkA11y(page)
    await page.keyboard.press('Escape')
    await expect(page.getByText('+ Simulate request')).toBeFocused()
  })
}

for (const [preset, expected, review] of [
  ['Safe internal email', 'Allowed', ''],
  ['Blocked destination', 'Blocked', ''],
  ['External', 'Pending approval', 'Approve'],
  ['Suspicious instruction', 'Pending approval', 'Deny'],
]) {
  test('end to end ' + preset, async ({ page }) => {
    await page.setViewportSize({ width: review ? 390 : 1366, height: 800 })
    const subject = 'Demo-' + crypto.randomUUID()
    await page.getByText('+ Simulate request').click()
    const modal = page.getByRole('dialog')
    await modal.getByRole('button', { name: new RegExp('^' + preset) }).click()
    await page.getByLabel('Subject', { exact: true }).fill(subject)
    await page.getByText('Evaluate email').click()
    await expect(modal.getByText(expected, { exact: true })).toBeInViewport()
    await modal.getByRole('button', { name: review ? 'Review request' : 'View details' }).click()
    const inspector = page.getByRole('region', { name: 'Request details' })
    await expect(inspector.getByText(subject)).toBeVisible()
    await expect(inspector.getByText(/No credential or payment card pattern/)).toBeVisible()
    await expect(inspector.getByText(expected, { exact: true })).toBeInViewport()
    if (preset === 'Suspicious instruction')
      await expect(inspector.getByText(/Possible prompt injection/)).toBeVisible()
    if (review) {
      await inspector.getByRole('button', { name: review, exact: true }).click()
      await expect(inspector.getByText(/^(Approved|Denied) by local-reviewer/)).toBeVisible()
    }
    await checkA11y(page)
    await page.reload()
    await page.getByRole('searchbox').fill(subject)
    await page.getByRole('button', { name: new RegExp(subject) }).click()
    await expect(inspector.getByText(subject)).toBeVisible()
    const delivered = preset === 'Safe internal email' || review === 'Approve'
    await expect(inspector.getByText(/Simulated in local outbox/)).toHaveCount(delivered ? 1 : 0)
    await expect(
      inspector.getByText(review ? (review === 'Approve' ? 'Approved' : 'Denied') : expected, {
        exact: true,
      }),
    ).toBeVisible()
  })
}

test('keyboard simulation, pending filter and return to activity', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const subject = 'Keyboard-' + crypto.randomUUID()
  await page.getByText('+ Simulate request').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /^External recipient:/ }).focus()
  await page.keyboard.press('Enter')
  await page.getByLabel('Subject', { exact: true }).fill(subject)
  await page.keyboard.press('Enter')
  await page.getByText('Review request').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Request details' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByText('Back to activity')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('+ Simulate request')).toBeFocused()
  await page.getByRole('button', { name: /^Pending \d/ }).click()
  await expect(page.getByRole('button', { name: new RegExp(subject) })).toBeVisible()
  await page.getByRole('button', { name: /^Allowed \d/ }).click()
  await expect(page.getByRole('button', { name: new RegExp(subject) })).toHaveCount(0)
})

test('uncertain POST recovers from history on reload without resending', async ({ page }) => {
  const subject = 'Reload-' + crypto.randomUUID()
  let submitted = 0
  await page.route('**/api/v1/tool-calls', async (route) => {
    submitted++
    const response = await route.fetch()
    expect(response.ok()).toBeTruthy()
    await route.abort()
  })
  await page.getByText('+ Simulate request').click()
  await page.getByRole('button', { name: /^Safe internal email:/ }).click()
  await page.getByLabel('Subject', { exact: true }).fill(subject)
  await page.getByText('Evaluate email').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: new RegExp(subject) })).toHaveCount(1)
  expect(submitted).toBe(1)
})

test('failed refresh and retry preserve current selection', async ({ page }) => {
  await page.getByText('+ Simulate request').click()
  await page.getByRole('button', { name: /^Blocked destination:/ }).click()
  await page.getByText('Evaluate email').click()
  await page.getByText('View details').click()
  await expect(page.locator('.inspector .state')).toHaveText('Blocked')
  await page.route('**/api/v1/activity?*', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('last successful')
  await page.getByText('Retry').click()
  await expect(page.getByText('Connected')).toBeVisible()
  await expect(page.locator('.inspector .state')).toHaveText('Blocked')
})

if (process.env.AG_ENABLE_NOTES === '1') {
  test('optional shared note requires approval', async ({ page }) => {
    await page.getByText('+ Simulate request').click()
    await page.getByRole('combobox', { name: 'Tool', exact: true }).selectOption('note')
    await page.getByLabel('Subject', { exact: true }).fill('Fictional note')
    await page.getByLabel('What is the agent trying to do?').fill('Save a draft')
    await page.getByLabel('Message', { exact: true }).fill('Example text')
    await page.getByText('Evaluate note').click()
    await page.getByText('Review request').click()
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(page.getByText(/Simulated in local outbox/)).toBeVisible()
  })
}

test('theme choice persists without resetting the selected filter', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.getByRole('button', { name: /^Pending \d/ }).click()
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  await expect(page.getByRole('button', { name: /^Pending \d/ })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')
  await checkA11y(page)
})

test('filtering keeps counters and the first activity row steady during a slow response', async ({ page }) => {
  // Create a pending row so the test also works against an empty database.
  await page.getByText('+ Simulate request').click()
  await page.getByRole('button', { name: /^External recipient:/ }).click()
  await page.getByText('Evaluate email').click()
  await expect(page.getByText('Evaluation complete')).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText(/Last updated/)).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => true))
  const first = page.locator('.entry').first()
  const counters = page.locator('.metrics')
  const before = await counters.innerText()
  const top = (await first.boundingBox())!.y
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/v1/activity?*', async route => {
    await gate.promise
    await route.continue()
  })
  try {
    await page.getByRole('button', { name: /^Pending \d/ }).click()
    await expect(page.getByText('Loading activity…')).toBeVisible()
    expect(await counters.innerText()).toBe(before)
    expect((await first.boundingBox())?.y).toBe(top)
  } finally {
    gate.resolve()
  }
  await expect(page.getByText(/Last updated/)).toBeVisible()
  expect((await first.boundingBox())?.y).toBe(top)
})

test('reviewers can inspect policies, fixture limits and a flagged decision', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 850 })
  await page.getByRole('button', { name: 'Policies' }).click()
  const info = page.getByRole('dialog')
  await expect(info.getByText(/example.net/)).toBeVisible()
  await checkA11y(page)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Evaluation', exact: true }).click()
  await expect(info.getByText('Missed attacks')).toBeVisible()
  await checkA11y(page)
  await page.keyboard.press('Escape')
  await page.getByText('+ Simulate request').click()
  await page.getByRole('button', { name: /^Invalid address/ }).click()
  await page.getByText('Evaluate email').click()
  await expect(page.getByLabel('Recipient email')).toBeFocused()
  await page.getByRole('button', { name: /^Suspicious instruction/ }).click()
  const subject = crypto.randomUUID()
  await page.getByLabel('Subject', { exact: true }).fill(subject)
  await page.getByText('Evaluate email').click()
  await expect(page.getByText('Evaluation complete')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Findings/ }).click()
  await expect(page.getByRole('button', { name: /^Findings/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: new RegExp(subject) }).click()
  await expect(page.getByText('Decision trace')).toBeVisible()
  await expect(page.getByText(/Possible prompt injection/)).toBeVisible()
})

test('sensitive data is blocked and withheld from the inspector and list', async ({ page }) => {
  await page.getByText('+ Simulate request').click()
  await page.getByRole('button', { name: /^Sensitive message/ }).click()
  await page.getByText('Evaluate email').click()
  await page.getByText('View details').click()
  await expect(page.getByText(/Possible credential/)).toBeVisible()
  await expect(page.getByText(/demo-only-value/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0)
  await page.getByText('Back to activity').click()
  await page.getByRole('button', { name: /^Findings/ }).click()
  await expect(page.locator('.signals')).toContainText('Sensitive data')
  await checkA11y(page)
})

test('reviewer can add and remove an extra restriction', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 })
  const edit = async (value: string) => {
    await page.getByRole('button', { name: 'Policies' }).click()
    await page.getByRole('button', { name: 'Edit restrictions' }).click()
    await page.getByLabel('Additional denied domains').fill(value)
    await checkA11y(page)
    await page.getByRole('button', { name: 'Save policy' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByText(/Last updated/)).toBeVisible()
  }
  await edit('example.org')
  try {
    await page.getByText('+ Simulate request').click()
    await page.getByRole('button', { name: /^External recipient/ }).click()
    await page.getByText('Evaluate email').click()
    await expect(page.getByRole('dialog').getByText('Blocked', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
  } finally {
    await page.reload()
    await expect(page.getByText('Connected')).toBeVisible()
    await edit('')
  }
})
