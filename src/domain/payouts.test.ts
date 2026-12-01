import { describe, expect, it } from 'vitest'
import { addReferrer, markReferralPaid, referralState, saveReferral, voidReferralPayment } from './referrals'
import { NOW, makeLead, workspaceWith } from './testFixtures'
import { payoutSheet, payoutSheetCsv, payoutSheetText, referrerStatement, referrerStatementCsv, referrerStatementText, waitingDays, waitingLabel } from './payouts'
import { recordSale, updateSaleStage } from './workspace'
import type { Lead, Workspace } from './types'

const daysAgo = (days: number, hours = 0) => new Date(NOW.getTime() - days * 86_400_000 - hours * 3_600_000)

function activate(workspace: Workspace, lead: Lead, packageName: string, price: number | null, at: Date): Workspace {
  let next = recordSale(workspace, lead, packageName, at, price)
  const id = next.sales.find(sale => sale.lead.accountNumber === lead.accountNumber)!.id
  next = updateSaleStage(next, id, 'pending_confirmation', at)
  return updateSaleStage(next, id, 'activated', at, 'ATT')
}

/** Two referrers, one unpaid reward each plus an unpriced activation that must never be payable. */
function scenario() {
  const thabo = makeLead('5-1', { name: 'Thabo, Mokoena' })
  const lerato = makeLead('5-2', { name: 'Lerato Mthembu' })
  const mpho = makeLead('5-3', { name: 'Mpho Naidoo' })
  const unpriced = makeLead('5-4', { name: 'Unpriced Person' })
  let ws = workspaceWith(thabo, lerato, mpho, unpriced)
  ws = addReferrer(ws, 'Nandi Molefe', '082 000 0101', daysAgo(90))
  ws = addReferrer(ws, 'Simon "Si" Jacobs', '', daysAgo(80))
  const nandi = ws.referrers[0].id
  const simon = ws.referrers[1].id
  // Captured on different days, so "newest first" is a real order rather than insertion order.
  for (const [lead, referrerId, added] of [[lerato, nandi, 58], [thabo, nandi, 60], [mpho, simon, 59], [unpriced, simon, 57]] as const) {
    ws = saveReferral(ws, { referrerId, customerName: lead.name, customerContact: '', accountNumber: lead.accountNumber }, daysAgo(added))
  }
  ws = activate(ws, thabo, 'Everyday 20GB', 19_900, daysAgo(40))
  ws = activate(ws, mpho, 'Everyday 20GB', 19_900, daysAgo(12))
  ws = activate(ws, lerato, 'Home Connect', 29_900, daysAgo(3))
  ws = activate(ws, unpriced, 'Everyday 20GB', null, daysAgo(5))
  return { ws, nandi, simon, lerato }
}

const statesOf = (workspace: Workspace, now = NOW) => workspace.referrals.map(referral => referralState(workspace, referral, now))

describe('waiting time', () => {
  it('counts whole local days and never goes negative', () => {
    expect(waitingDays(daysAgo(0, 2).toISOString(), NOW)).toBe(0)
    expect(waitingDays(daysAgo(1).toISOString(), NOW)).toBe(1)
    expect(waitingDays(daysAgo(40).toISOString(), NOW)).toBe(40)
    expect(waitingDays(new Date(NOW.getTime() + 86_400_000).toISOString(), NOW)).toBe(0)
    expect(waitingDays('not a date', NOW)).toBe(0)
    expect(waitingLabel(0)).toBe('today')
    expect(waitingLabel(1)).toBe('1 day')
    expect(waitingLabel(12)).toBe('12 days')
  })
})

describe('payout sheet', () => {
  it('lists only rewards that are ready and unpaid, grouped by the person owed', () => {
    const { ws } = scenario()
    const sheet = payoutSheet(statesOf(ws), NOW)
    expect(sheet.lines).toHaveLength(3)
    expect(sheet.totalCents).toBe(7_000)
    expect(sheet.groups.map(group => [group.referrerName, group.amountCents])).toEqual([
      ['Nandi Molefe', 5_000],
      ['Simon "Si" Jacobs', 2_000],
    ])
    // The longest wait is paid first, whichever referrer it belongs to.
    expect(sheet.lines.map(line => [line.customerName, line.waitingDays])).toEqual([
      ['Thabo, Mokoena', 40],
      ['Mpho Naidoo', 12],
      ['Lerato Mthembu', 3],
    ])
    expect(sheet.lines[0].accountNumber).toBe('5-1')
    expect(sheet.lines[0].packageName).toBe('Everyday 20GB')
    expect(sheet.groups[0].longestWaitDays).toBe(40)
    expect(sheet.oldestActivatedAt).toBe(sheet.lines[0].activatedAt)
    // An unpriced activation is money that cannot be calculated yet, so it is never owed.
    expect(sheet.lines.some(line => line.customerName === 'Unpriced Person')).toBe(false)
  })

  it('leaves the sheet as soon as the reward is marked paid', () => {
    const { ws, lerato } = scenario()
    const referral = ws.referrals.find(item => item.accountNumber === lerato.accountNumber)!
    const paid = markReferralPaid(ws, referral.id, NOW)
    const sheet = payoutSheet(statesOf(paid), NOW)
    expect(sheet.lines.map(line => line.customerName)).toEqual(['Thabo, Mokoena', 'Mpho Naidoo'])
    expect(sheet.totalCents).toBe(4_000)
    // The same ready reward is still counted once, never twice.
    expect(payoutSheet(statesOf(paid, new Date(NOW.getTime() + 86_400_000)), NOW).totalCents).toBe(4_000)
  })

  it('writes a pasteable sheet and an importable CSV, escaping awkward names', () => {
    const { ws } = scenario()
    const sheet = payoutSheet(statesOf(ws), NOW)
    const text = payoutSheetText(sheet, NOW)
    expect(text).toContain('REFERRAL PAYOUTS')
    expect(text).toContain('Nandi Molefe · 082 000 0101 — R50.00')
    expect(text).toContain('R20.00 · Thabo, Mokoena · 5-1 · Everyday 20GB · waiting 40 days')
    expect(text).toContain('Simon "Si" Jacobs — R20.00')
    expect(text).toContain('TOTAL DUE R70.00')
    expect(text).toContain('3 payments · R70.00 owed')
    expect(text).not.toMatch(/bank|account holder/i)

    const csv = payoutSheetCsv(sheet)
    const [header, first] = csv.split('\r\n')
    expect(header).toBe('Referrer,Contact,Customer,Account,Package,Activated,Waiting days,Amount (ZAR)')
    // A customer name with a comma and a referrer name with quotes both survive a spreadsheet.
    expect(first).toBe('Nandi Molefe,082 000 0101,"Thabo, Mokoena",5-1,Everyday 20GB,2026-09-18,40,20.00')
    expect(csv).toContain('"Simon ""Si"" Jacobs",')
    expect(csv.split('\r\n')).toHaveLength(4)
  })

  it('says nothing is owed when nothing is ready', () => {
    const empty = payoutSheet([], NOW)
    expect(empty).toMatchObject({ lines: [], groups: [], totalCents: 0, oldestActivatedAt: null })
    expect(payoutSheetText(empty, NOW)).toContain('Nothing is owed right now.')
    expect(payoutSheetCsv(empty)).toBe('Referrer,Contact,Customer,Account,Package,Activated,Waiting days,Amount (ZAR)')
  })
})

describe('referrer statement', () => {
  it('collects one person’s referrals, money and payment history', () => {
    const { ws, nandi } = scenario()
    const solved = referrerStatement(ws, nandi, NOW)!
    expect(solved.referrer.name).toBe('Nandi Molefe')
    expect(solved.totals).toMatchObject({ referralCount: 2, readyCount: 2, dueCents: 5_000, paidCents: 0 })
    expect(solved.referrals.map(referral => [referral.customerName, referral.statusLabel, referral.dueCents])).toEqual([
      ['Lerato Mthembu', 'Ready to pay', 3_000],
      ['Thabo, Mokoena', 'Ready to pay', 2_000],
    ])
    expect(solved.payments).toEqual([])
    // Another person's customers never leak into the statement.
    expect(solved.referrals.some(referral => referral.customerName === 'Mpho Naidoo')).toBe(false)
    expect(referrerStatement(ws, 'missing-person', NOW)).toBeNull()
  })

  it('keeps paid and corrected marks in the statement without paying twice', () => {
    const { ws, nandi, lerato } = scenario()
    const referral = ws.referrals.find(item => item.accountNumber === lerato.accountNumber)!
    const paid = markReferralPaid(ws, referral.id, NOW)
    const corrected = voidReferralPayment(paid, referral.id, paid.referrals.find(item => item.id === referral.id)!.payments[0].id, NOW)
    const after = referrerStatement(corrected, nandi, NOW)!
    expect(after.payments).toHaveLength(1)
    expect(after.payments[0]).toMatchObject({ amountCents: 3_000, customerName: 'Lerato Mthembu', packageName: 'Home Connect' })
    expect(after.payments[0].voidedAt).not.toBeNull()
    expect(referrerStatementText(after, NOW)).toContain('CORRECTED, NOT COUNTED')

    const stillPaid = referrerStatement(paid, nandi, NOW)!
    expect(stillPaid.payments[0].voidedAt).toBeNull()
    expect(referrerStatementText(stillPaid, NOW)).toContain('R30.00 paid')
  })

  it('writes a statement and a CSV that match the records', () => {
    const { ws, nandi, lerato } = scenario()
    const referral = ws.referrals.find(item => item.accountNumber === lerato.accountNumber)!
    const paid = markReferralPaid(ws, referral.id, NOW)
    const statement = referrerStatement(paid, nandi, NOW)!
    const text = referrerStatementText(statement, NOW)
    expect(text).toContain('REFERRER STATEMENT · Nandi Molefe')
    expect(text).toContain('082 000 0101')
    expect(text).toContain('2 referrals · R20.00 ready to pay · R30.00 paid to date')
    expect(text).toContain('Lerato Mthembu · 5-2 · Paid · R30.00 paid')
    expect(text).toContain('Thabo, Mokoena · 5-1 · Ready to pay · R20.00 ready')
    expect(text).toContain('PAYMENTS')
    expect(text).toContain('Home Connect')
    expect(text).not.toMatch(/bank|account holder/i)

    const csv = referrerStatementCsv(statement)
    expect(csv.split('\r\n')).toHaveLength(3)
    expect(csv.split('\r\n')[0]).toBe('Customer,Account,Status,Ready (ZAR),Paid (ZAR),Paid on,Activated')
    expect(csv).toContain('"Thabo, Mokoena",5-1,Ready to pay,20.00,,,2026-09-18')
    expect(csv).toContain('Lerato Mthembu,5-2,Paid,0.00,30.00,2026-10-28,2026-10-25')
  })
})
