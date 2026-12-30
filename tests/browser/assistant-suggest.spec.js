// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// The assistant's Suggest… in a processing dialog (Build Depth Maps), against a stand-in
// for Anthropic's streaming API: the suggestion shows in the dialog, Apply fills the
// field and runs nothing, and the next question tells the assistant what was applied.
// And a proposed step: its card's Run runs it, and the answer goes on with its result.
const PROJECT = new URL('../fixtures/projects/v2/aukerman-5.websfm', import.meta.url)

async function openFixture(page) {
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?._instance?.setupState)
  await page.evaluate((b64) => {
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    window.__fixture = new File([u8], 'aukerman-5.websfm')
  }, readFileSync(PROJECT).toString('base64'))
  await page.evaluate(() => {
    document.querySelector('#app').__vue_app__._instance.setupState.importProjectFile(window.__fixture)
  })
  if (await page.evaluate(() => typeof window.showDirectoryPicker === 'function')) {
    await page
      .getByRole('dialog', { name: 'Open project file' })
      .getByRole('button', { name: 'In this browser' })
      .click()
  }
  await expect(page.locator('.toast', { hasText: 'Project opened' })).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  if (await page.locator('.project-backdrop').isVisible()) await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().newProjectOpen = false
  })
}

const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
const start = {
  type: 'message_start',
  message: {
    id: 'm',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [],
    stop_reason: null,
    usage: { input_tokens: 1, output_tokens: 0 },
  },
}
const end = (reason) => [
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 1 } },
  { type: 'message_stop' },
]
const textReply = (text) =>
  sse([
    start,
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    ...end('end_turn'),
  ])
const toolReply = (name, input) =>
  sse([
    start,
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu1', name, input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    ...end('tool_use'),
  ])

test('Suggest… fills the settings the user applies, and the assistant hears so', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('websfm.assistant.enabled', 'true')
    localStorage.setItem('websfm.assistant.keys', JSON.stringify({ anthropic: 'sk-ant-test-0000000000' }))
  })
  const bodies = []
  const replies = [
    toolReply('suggest_settings', {
      operation: 'depth-maps',
      changes: [{ key: 'maxSources', value: '6', reason: 'Each photo overlaps about six others.' }],
    }),
    textReply('Fewer source views suit this block.'),
    textReply('Noted.'),
  ]
  await page.route('https://api.anthropic.com/**', async (route) => {
    bodies.push(JSON.parse(route.request().postData() || '{}'))
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
      body: replies.shift(),
    })
  })
  await openFixture(page)
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().depthMapsOpen = true
  })
  const depthMaps = () =>
    page.evaluate(
      async () => (await import('/src/stores/useReconstructionStore.js')).useReconstructionStore().depthMapCount,
    )
  const before = await depthMaps()
  const dialog = page.getByRole('dialog', { name: 'Build Depth Maps' })
  await dialog.getByRole('button', { name: 'Suggest…' }).click()

  const card = dialog.locator('.suggestion')
  await expect(card).toContainText('Each photo overlaps about six others.')
  await expect(card).toContainText('10 → 6')
  await expect(dialog.locator('.suggest-box')).toContainText('Fewer source views suit this block.')
  // The question named the dialog; the model was given the tool.
  expect(bodies[0].messages.at(-1).content).toContain('(depth-maps)')
  expect(bodies[0].tools.map((t) => t.name)).toContain('suggest_settings')

  await card.getByRole('button', { name: 'Apply' }).click()
  await expect(card).toContainText('1 setting filled into the dialog.')
  await expect(dialog.locator('#maxSources')).toHaveValue('6')
  // Nothing ran: the dialog is still open on its settings, the depth maps as they were.
  await expect(dialog).toBeVisible()
  expect(await depthMaps()).toBe(before)

  // Closed, the dialog leaves the chat, where the next question carries what was applied.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  const panel = page.locator('aside.assistant')
  await expect(panel.locator('.suggestion')).toContainText('1 setting filled into the dialog.')
  await panel.locator('textarea').fill('Thanks')
  await panel.getByRole('button', { name: 'Send' }).click()
  await expect(panel).toContainText('Noted.')
  expect(bodies[2].messages.at(-1).content).toContain(
    'The user applied 1 of the 1 settings you suggested to Build Depth Maps (maxSources)',
  )
  expect(errors).toEqual([])
})

test('a proposed step runs from its card, and the answer goes on with how it went', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(180_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('websfm.assistant.enabled', 'true')
    localStorage.setItem('websfm.assistant.open', 'true')
    localStorage.setItem('websfm.assistant.keys', JSON.stringify({ anthropic: 'sk-ant-test-0000000000' }))
  })
  const bodies = []
  const replies = [
    toolReply('propose_command', {
      command: 'run detect preset=low overwrite=true',
      reason: 'Detect the keypoints again.',
    }),
    textReply('Detection finished on every photo.'),
  ]
  await page.route('https://api.anthropic.com/**', async (route) => {
    bodies.push(JSON.parse(route.request().postData() || '{}'))
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
      body: replies.shift(),
    })
  })
  await openFixture(page)
  const panel = page.locator('aside.assistant')
  await panel.locator('textarea').fill('Detect the keypoints again')
  await panel.getByRole('button', { name: 'Send' }).click()

  // The answer waits at the card: one request so far, Stop in place of Send.
  const card = panel.locator('.proposal')
  await expect(card).toContainText('run detect preset=low overwrite=true')
  await expect(panel.getByRole('button', { name: 'Stop' })).toBeVisible()
  expect(bodies).toHaveLength(1)

  await card.getByRole('button', { name: 'Run' }).click()
  await expect(card).toContainText(/Done in [\d.,]+ s\./, { timeout: 150_000 })
  await expect(panel).toContainText('Detection finished on every photo.')
  await expect(panel.getByRole('button', { name: 'Send' })).toBeVisible()
  // The model's second request carries the run's result as the proposal's answer.
  expect(bodies).toHaveLength(2)
  const result = bodies[1].messages.at(-1).content.find((b) => b.type === 'tool_result')
  expect(result.content).toMatch(/^The user ran it; it finished in [\d.]+ s\.\nWhat it logged/)
  expect(result.content).toMatch(/ {2}Detection {2}success {2}/)
  // Logged as the assistant's, with the line that does the same.
  const logged = await page.evaluate(async () => {
    const { useLog } = await import('/src/composables/useLog.js')
    return useLog().entries.value.map((e) => e.message)
  })
  expect(logged).toContain('Assistant › run detect preset=low overwrite=true')
  expect(errors).toEqual([])
})
