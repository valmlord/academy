import { expect, test, type APIRequestContext } from '@playwright/test'

// Only the request fixture: the workspace has no browser and cannot download one, so these scenarios talk HTTP to the
// built page server (make serve-web), which renders the slots and proxies /api to bin/server. The backend runs with
// CALENDAR_NOW=2026-03-01T08:00:00Z; every test creates its own schedule and event type through the /api proxy, so
// the tests do not depend on each other or on earlier runs.

type Slot = { start: string; text: string }

async function createdId(response: Awaited<ReturnType<APIRequestContext['post']>>): Promise<string> {
  expect(response.status()).toBe(201)
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null || !('id' in body) || typeof body.id !== 'string') {
    throw new Error(`201 without a string id: ${JSON.stringify(body)}`)
  }
  return body.id
}

async function createEventType(request: APIRequestContext, timeZone: string, day: number): Promise<string> {
  const weekly = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: '00:00', end: '24:00' }))
  const scheduleId = await createdId(
    await request.post('/api/schedules', { data: { name: `E2E ${day}`, timeZone, weekly, overrides: [] } }),
  )
  return createdId(
    await request.post('/api/event-types', {
      data: {
        title: 'E2E', durationMinutes: 30, slotIncrementMinutes: 30, bufferBeforeMinutes: 0, bufferAfterMinutes: 0,
        minimumNoticeMinutes: 0, bookingWindowDays: 60, scheduleId,
      },
    }),
  )
}

// The slots exactly as the server rendered them: what an invitee sees before any JavaScript runs.
async function slotsOnPage(request: APIRequestContext, path: string): Promise<Slot[]> {
  const page = await request.get(path, { headers: { accept: 'text/html' } })
  expect(page.status()).toBe(200)
  const html = await page.text()
  return [...html.matchAll(/data-slot-start="([^"]+)"[^>]*>([^<]*)</g)].map(([, start, text]) => ({ start, text }))
}

function booking(eventTypeId: string, start: string, invitee: string) {
  return {
    data: { eventTypeId, start, inviteeName: invitee, inviteeEmail: `${invitee}@example.com`, inviteeTimeZone: 'UTC' },
  }
}

test('a free slot on the server-rendered page can be booked, and then it is gone', async ({ request }) => {
  const id = await createEventType(request, 'UTC', 10)
  const page = `/book/${id}?date=2026-03-10&tz=Asia/Kolkata`
  const slot = (await slotsOnPage(request, page)).find(({ text }) => text === '10:00')
  expect(slot, '10:00 in Kolkata is 04:30 UTC, inside the all-day schedule').toBeDefined()
  const start = slot?.start ?? ''

  expect((await request.post('/api/bookings', booking(id, start, 'anna'))).status()).toBe(201)

  expect((await slotsOnPage(request, page)).map((s) => s.start)).not.toContain(start)
})

test('a slot taken by someone else answers 409 slot_taken, and there is one booking', async ({ request }) => {
  const id = await createEventType(request, 'UTC', 11)
  const [first] = await slotsOnPage(request, `/book/${id}?date=2026-03-11&tz=UTC`)
  expect(first).toBeDefined()
  expect((await request.post('/api/bookings', booking(id, first.start, 'other'))).status()).toBe(201)

  const second = await request.post('/api/bookings', booking(id, first.start, 'anna'))

  expect(second.status()).toBe(409)
  expect(await second.json()).toMatchObject({ code: 'slot_taken' })
  const list = await request.get('/api/bookings', {
    params: { from: '2026-03-11T00:00:00Z', to: '2026-03-12T00:00:00Z' },
  })
  expect(list.status()).toBe(200)
  const { items }: { items: Array<{ start: string }> } = await list.json()
  expect(items.filter((b) => b.start === first.start)).toHaveLength(1)
})

test('on the spring-forward date the page skips the missing hour', async ({ request }) => {
  const id = await createEventType(request, 'UTC', 29)

  const times = (await slotsOnPage(request, `/book/${id}?date=2026-03-29&tz=Europe/Berlin`)).map((s) => s.text)

  expect(times).toContain('01:30')
  expect(times).toContain('03:00')
  expect(times.filter((t) => t.startsWith('02:'))).toEqual([])
  expect(times).toHaveLength(46) // a 23-hour day in 30-minute slots
})
