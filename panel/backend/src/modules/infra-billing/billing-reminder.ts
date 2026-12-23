export type BillingReminderRow = {
    nodeName: string;
    nextBillingAt: Date;
    amountMinor: number | null;
    currency: string;
};

export function billingReminderDates(now: Date) {
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const day = 86_400_000;
    return [1, 2, 3, 7].map((days) => ({
        from: new Date(midnight + days * day),
        to: new Date(midnight + (days + 1) * day),
    }));
}

export function billingReminderTotals(rows: BillingReminderRow[]) {
    const amounts = new Map<string, number>();
    for (const { currency, amountMinor } of rows) {
        if (amountMinor !== null) amounts.set(currency, (amounts.get(currency) ?? 0) + amountMinor);
    }
    return [...amounts.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, amountMinor]) => ({ currency, amountMinor }));
}

export function formatBillingReminder(rows: BillingReminderRow[], html = false) {
    const escape = (name: string) =>
        html ? name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') : name;
    const bold = (value: string) => (html ? '<b>' + value + '</b>' : value);
    const amount = (minor: number, currency: string) => (minor / 100).toFixed(2) + ' ' + currency;
    const header = bold('🟠 Напоминание об оплате ноды');
    const lines = rows.map(
        (row) =>
            escape(row.nodeName.replace(/[\r\n]+/g, ' ')) +
            ' · до ' +
            bold(new Date(row.nextBillingAt).toISOString().slice(0, 10)) +
            ' · ' +
            (row.amountMinor === null ? 'сумма не указана' : amount(row.amountMinor, row.currency)),
    );
    const totals = billingReminderTotals(rows).map((row) => amount(row.amountMinor, row.currency));
    return [
        header,
        '',
        ...lines,
        ...(totals.length ? ['', 'Сумма ' + totals.join(' · ')] : []),
    ].join('\n');
}
