import { formatDate, localDayKey } from './dates'
import { formatRand } from './money'
import {
  createReferralIndex, EMPTY_REFERRER_TOTALS, referralState, referralStatusLabel, summariseReferrers,
  type ReferralState, type ReferralStatus, type ReferrerTotals,
} from './referrals'
import type { Referrer, Workspace } from './types'

/**
 * Money owed and the paperwork for paying it.
 *
 * Nothing here decides that a transfer happened: a referral is only on a payout sheet while
 * `referralState` says it is ready, and it leaves the sheet when the user marks it paid. Both
 * sheets are plain text and CSV so they can be sent to a person or handed to bookkeeping,
 * and neither contains banking details, because the app never stores any.
 */

const MS_PER_DAY = 86_400_000
const localMidnight = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate())

/** Whole days since an activation, measured local midnight to local midnight and never negative. */
export function waitingDays(activatedAt: string, now: Date): number {
  const at = new Date(activatedAt)
  if (Number.isNaN(at.getTime())) return 0
  return Math.max(0, Math.round((localMidnight(now).getTime() - localMidnight(at).getTime()) / MS_PER_DAY))
}

/** `today`, `1 day` or `12 days`. */
export function waitingLabel(days: number): string {
  if (days <= 0) return 'today'
  return days === 1 ? '1 day' : `${days} days`
}

export interface PayoutLine {
  referralId: string
  referrerId: string
  referrerName: string
  referrerContact: string
  customerName: string
  accountNumber: string
  packageName: string
  amountCents: number
  activatedAt: string
  /** How long this reward has been owed, so nothing quietly ages. */
  waitingDays: number
}

export interface PayoutGroup {
  referrerId: string
  referrerName: string
  referrerContact: string
  lines: PayoutLine[]
  amountCents: number
  longestWaitDays: number
}

export interface PayoutSheet {
  /** Newest lines last: whoever has waited longest is paid first. */
  lines: PayoutLine[]
  groups: PayoutGroup[]
  totalCents: number
  oldestActivatedAt: string | null
}

/**
 * Every reward that is ready and unpaid, grouped by the person it is owed to.
 * A referral missing a price, still in vetting or already paid is deliberately absent.
 */
export function payoutSheet(states: ReferralState[], now: Date): PayoutSheet {
  const lines: PayoutLine[] = []
  for (const state of states) {
    const { referral, referrer, sale, status, dueCents } = state
    if (status !== 'ready' || dueCents <= 0 || !referral.accountNumber || !sale?.activatedAt) continue
    lines.push({
      referralId: referral.id, referrerId: referrer.id, referrerName: referrer.name, referrerContact: referrer.contact,
      customerName: referral.customerName, accountNumber: referral.accountNumber, packageName: sale.packageName,
      amountCents: dueCents, activatedAt: sale.activatedAt, waitingDays: waitingDays(sale.activatedAt, now),
    })
  }
  lines.sort((a, b) => a.activatedAt.localeCompare(b.activatedAt) || a.referrerName.localeCompare(b.referrerName))
  const groups = new Map<string, PayoutGroup>()
  for (const line of lines) {
    const group = groups.get(line.referrerId) ?? {
      referrerId: line.referrerId, referrerName: line.referrerName, referrerContact: line.referrerContact,
      lines: [], amountCents: 0, longestWaitDays: 0,
    }
    group.lines.push(line)
    group.amountCents += line.amountCents
    group.longestWaitDays = Math.max(group.longestWaitDays, line.waitingDays)
    groups.set(line.referrerId, group)
  }
  return {
    lines,
    // The largest debt first, then the longest wait, then a stable name order.
    groups: [...groups.values()].sort((a, b) => b.amountCents - a.amountCents
      || b.longestWaitDays - a.longestWaitDays || a.referrerName.localeCompare(b.referrerName)),
    totalCents: lines.reduce((sum, line) => sum + line.amountCents, 0),
    oldestActivatedAt: lines[0]?.activatedAt ?? null,
  }
}

/** A message you can paste into WhatsApp or an email after you have sent the money. */
export function payoutSheetText(sheet: PayoutSheet, now: Date): string {
  const heading = `REFERRAL PAYOUTS · ${formatDate(now, { day: 'numeric', month: 'long', year: 'numeric' })}`
  if (!sheet.lines.length) return `${heading}\n\nNothing is owed right now.`
  const blocks = sheet.groups.map(group => [
    `${group.referrerName}${group.referrerContact ? ` · ${group.referrerContact}` : ''} — ${formatRand(group.amountCents)}`,
    ...group.lines.map(line => `  ${formatRand(line.amountCents)} · ${line.customerName} · ${line.accountNumber} · ${line.packageName} · ${line.waitingDays ? `waiting ${waitingLabel(line.waitingDays)}` : 'activated today'}`),
  ].join('\n'))
  return [
    heading,
    `${sheet.lines.length} payment${sheet.lines.length === 1 ? '' : 's'} · ${formatRand(sheet.totalCents)} owed`,
    '',
    blocks.join('\n\n'),
    '',
    `TOTAL DUE ${formatRand(sheet.totalCents)}`,
    'Send the money yourself, then mark each referral paid in the app.',
  ].join('\n')
}

const csvCell = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
const csvRow = (cells: string[]) => cells.map(csvCell).join(',')
const csvCents = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2))

/** One row per payment, so bookkeeping can total it without parsing prose. */
export function payoutSheetCsv(sheet: PayoutSheet): string {
  const rows = sheet.lines.map(line => csvRow([
    line.referrerName, line.referrerContact, line.customerName, line.accountNumber, line.packageName,
    localDayKey(new Date(line.activatedAt)), String(line.waitingDays), csvCents(line.amountCents),
  ]))
  return [csvRow(['Referrer', 'Contact', 'Customer', 'Account', 'Package', 'Activated', 'Waiting days', 'Amount (ZAR)']), ...rows].join('\r\n')
}

export interface StatementReferral {
  referralId: string
  customerName: string
  accountNumber: string | null
  status: ReferralStatus
  statusLabel: string
  dueCents: number
  /** The active payment for this customer, if one was recorded. */
  paidCents: number | null
  paidAt: string | null
  activatedAt: string | null
  createdAt: string
}

export interface StatementPayment {
  id: string
  paidAt: string
  amountCents: number
  customerName: string
  accountNumber: string
  packageName: string
  voidedAt: string | null
}

export interface ReferrerStatement {
  referrer: Referrer
  totals: ReferrerTotals
  /** Newest first. */
  referrals: StatementReferral[]
  /** Newest first, corrected marks included so history is never rewritten. */
  payments: StatementPayment[]
}

/** Everything one person's relationship is made of, derived from the sale and payment records. */
export function referrerStatement(workspace: Workspace, referrerId: string, now: Date): ReferrerStatement | null {
  const referrer = workspace.referrers.find(item => item.id === referrerId)
  if (!referrer) return null
  const index = createReferralIndex(workspace)
  const own = workspace.referrals.filter(referral => referral.referrerId === referrerId)
  const states = own.map(referral => referralState(workspace, referral, now, index))
  const totals = summariseReferrers(workspace, states).get(referrerId) ?? EMPTY_REFERRER_TOTALS
  const referrals = states.map(state => ({
    referralId: state.referral.id,
    customerName: state.referral.customerName,
    accountNumber: state.referral.accountNumber,
    status: state.status,
    statusLabel: referralStatusLabel(state.status),
    dueCents: state.dueCents,
    paidCents: state.payment?.amountCents ?? null,
    paidAt: state.payment?.paidAt ?? null,
    activatedAt: state.sale?.stage === 'activated' ? state.sale.activatedAt : null,
    createdAt: state.referral.createdAt,
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const payments = own.flatMap(referral => referral.payments.map(payment => ({
    id: payment.id, paidAt: payment.paidAt, amountCents: payment.amountCents, customerName: payment.customerName,
    accountNumber: payment.accountNumber, packageName: payment.packageName, voidedAt: payment.voidedAt,
  }))).sort((a, b) => b.paidAt.localeCompare(a.paidAt))
  return { referrer, totals, referrals, payments }
}

/** A statement to send to the referrer. It never mentions banking details because none are stored. */
export function referrerStatementText(statement: ReferrerStatement, now: Date): string {
  const { referrer, totals, referrals, payments } = statement
  const lines = [
    `REFERRER STATEMENT · ${referrer.name}`,
    `${formatDate(now, { day: 'numeric', month: 'long', year: 'numeric' })}${referrer.contact ? ` · ${referrer.contact}` : ''}${referrer.archivedAt ? ' · ARCHIVED' : ''}`,
    '',
    `${totals.referralCount} referral${totals.referralCount === 1 ? '' : 's'} · ${formatRand(totals.dueCents)} ready to pay · ${formatRand(totals.paidCents)} paid to date`,
    '',
    'REFERRALS',
  ]
  if (!referrals.length) lines.push('  (none yet)')
  for (const referral of referrals) {
    const money = referral.paidCents !== null
      ? `${formatRand(referral.paidCents)} paid ${referral.paidAt ? formatDate(referral.paidAt) : ''}`.trim()
      : referral.dueCents ? `${formatRand(referral.dueCents)} ready` : 'nothing due'
    lines.push(`  ${referral.customerName} · ${referral.accountNumber ?? 'no account linked'} · ${referral.statusLabel} · ${money}`)
  }
  lines.push('', 'PAYMENTS')
  if (!payments.length) lines.push('  (none recorded)')
  for (const payment of payments) {
    lines.push(`  ${formatDate(payment.paidAt)} · ${formatRand(payment.amountCents)} · ${payment.customerName} · ${payment.packageName}${payment.voidedAt ? ' · CORRECTED, NOT COUNTED' : ''}`)
  }
  lines.push('', 'Payments are sent outside the app and marked paid manually.')
  return lines.join('\n')
}

/** One row per referral, so the statement can be filed alongside the payout sheet. */
export function referrerStatementCsv(statement: ReferrerStatement): string {
  const rows = statement.referrals.map(referral => csvRow([
    referral.customerName, referral.accountNumber ?? '', referral.statusLabel, csvCents(referral.dueCents),
    csvCents(referral.paidCents), referral.paidAt ? localDayKey(new Date(referral.paidAt)) : '',
    referral.activatedAt ? localDayKey(new Date(referral.activatedAt)) : '',
  ]))
  return [csvRow(['Customer', 'Account', 'Status', 'Ready (ZAR)', 'Paid (ZAR)', 'Paid on', 'Activated']), ...rows].join('\r\n')
}
