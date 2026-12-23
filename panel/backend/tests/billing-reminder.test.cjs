const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const loadTypescript = require('./load-typescript.cjs');

const { billingReminderDates, billingReminderTotals, formatBillingReminder } = loadTypescript(
    path.resolve(__dirname, '../src/modules/infra-billing/billing-reminder.ts'),
);

test('billing selects only the UTC dates 1, 2, 3 and 7 days ahead across year boundaries', () => {
    const dates = billingReminderDates(new Date('2026-12-30T23:59:59.999Z'));
    assert.deepEqual(dates.map(({ from }) => from.toISOString()), [
        '2026-12-31T00:00:00.000Z',
        '2027-01-01T00:00:00.000Z',
        '2027-01-02T00:00:00.000Z',
        '2027-01-06T00:00:00.000Z',
    ]);
    for (const { from, to } of dates) assert.equal(to - from, 86_400_000);
});

test('one digest includes unpriced entries, zero and separate currency totals', () => {
    const nextBillingAt = new Date('2026-10-21T00:00:00Z');
    const rows = [
        { nodeName: 'Germany', amountMinor: 1000, currency: 'USD' },
        { nodeName: 'Germany', amountMinor: 2000, currency: 'USD' },
        { nodeName: '<EU>&\nrelay', amountMinor: 0, currency: 'EUR' },
        { nodeName: 'Old node', amountMinor: null, currency: 'RUB' },
    ].map((row) => ({ ...row, nextBillingAt }));
    assert.deepEqual(billingReminderTotals(rows), [
        { currency: 'EUR', amountMinor: 0 },
        { currency: 'USD', amountMinor: 3000 },
    ]);
    assert.match(formatBillingReminder(rows), /Germany · до 2026-10-21 · 10.00 USD/);
    assert.match(formatBillingReminder(rows), /Сумма 0.00 EUR · 30.00 USD$/);
    const html = formatBillingReminder(rows, true);
    assert.match(html, /&lt;EU&gt;&amp; relay · до <b>2026-10-21<\/b>/);
    assert.match(html, /Old node .* сумма не указана/);
    assert.equal(html.split('\n').filter((line) => line.length).length, 6);
});
const scheduler = loadTypescript(
    path.resolve(__dirname, '../src/scheduler/tasks/crm/infra-billing-nodes-notifications/infra-billing-nodes-notifications.task.ts'),
    {
        '@libs/contracts/constants/events/events': require('../libs/contract/build/backend/constants'),
        '@integration-modules/notifications/interfaces': loadTypescript(
            path.resolve(__dirname, '../src/integration-modules/notifications/interfaces/crm.event.interface.ts'),
        ),
        '@modules/infra-billing/queries/get-billing-nodes-for-notifications/get-billing-nodes-for-notifications.query': {
            GetBillingNodesForNotificationsQuery: class {},
        },
        '@modules/infra-billing/billing-reminder': { billingReminderTotals, formatBillingReminder },
    },
);

test('scheduler emits a single CRM summary and skips empty results', async () => {
    const nextBillingAt = new Date('2026-10-21T00:00:00Z');
    const items = ['Germany', 'Netherlands'].map((nodeName) => ({
        nodeName, nextBillingAt, amountMinor: 1000, currency: 'USD',
    }));
    const events = [];
    let response = items;
    const task = new scheduler.InfraBillingNodesNotificationsTask(
        { execute: async () => ({ isOk: true, response }) },
        { emitAsync: async (...args) => events.push(args) },
    );
    await task.handleCron();
    response = [];
    await task.handleCron();
    assert.equal(events.length, 1);
    const [[name, event]] = events;
    assert.equal(name, 'crm.infra_billing_payment_reminder');
    assert.deepEqual(event.data.billingSummary.items, items);
    assert.deepEqual(event.data.billingSummary.totals, [{ currency: 'USD', amountMinor: 2000 }]);
});
