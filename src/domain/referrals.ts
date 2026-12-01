import { exclusionReason } from './import'
import { referralRewardCents } from './money'
import { createQueueIndex, readiness, type QueueIndex, type Readiness } from './queue'
import { makeId, type Lead, type Referral, type ReferralPayment, type Referrer, type Sale, type Workspace } from './types'

export type ReferralStatus = 'needs_link' | 'not_in_list' | 'age_review' | 'excluded' | 'not_interested' | 'sale_missing'
  | 'awaiting_sale' | 'credit_vetting' | 'pending_confirmation' | 'declined' | 'needs_price' | 'ready' | 'paid' | 'paid_review'

/** Statuses that need a human decision or missing detail. Shared by the tracker and referrer totals. */
export const referralAttentionStatuses: ReferralStatus[] = ['needs_link', 'not_in_list', 'age_review', 'excluded', 'sale_missing', 'needs_price', 'paid_review']

/** One user-facing name per derived status, shared by the tracker, statements and their exports. */
const referralStatusLabels: Record<ReferralStatus, string> = {
  needs_link: 'Needs account', not_in_list: 'Not in lead list', age_review: 'Age review needed', excluded: 'Excluded',
  not_interested: 'Not interested', sale_missing: 'Sale record removed', awaiting_sale: 'Awaiting sale', credit_vetting: 'Credit vetting',
  pending_confirmation: 'Awaiting confirmation', declined: 'Vetting declined', needs_price: 'Needs price',
  ready: 'Ready to pay', paid: 'Paid', paid_review: 'Paid · review',
}

export function referralStatusLabel(status: ReferralStatus): string {
  return referralStatusLabels[status]
}

/** The pill tone for a status, shared by the tracker and statements so colours cannot drift. */
export function referralStatusTone(status: ReferralStatus): 'good' | 'muted' | 'warning' | 'neutral' {
  if (status === 'ready' || status === 'paid') return 'good'
  if (referralAttentionStatuses.includes(status)) return 'warning'
  if (status === 'declined' || status === 'not_interested') return 'muted'
  return 'neutral'
}

export interface ReferralState {
  referral: Referral
  referrer: Referrer
  sale: Sale | undefined
  lead: Lead | undefined
  leadReadiness: Readiness | undefined
  status: ReferralStatus
  /** Only an activated, priced, unpaid referral has a payable amount. */
  dueCents: number
  payment: ReferralPayment | undefined
}

/** A declined attempt must not hide a newer open or completed sale for the same customer. */
export function referralSale(workspace: Workspace, referral: Referral): Sale | undefined {
  if (!referral.accountNumber) return undefined
  const sales = workspace.sales.filter(sale => sale.lead.accountNumber === referral.accountNumber)
  const newest = (items: Sale[]) => [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  return newest(sales.filter(sale => sale.stage !== 'declined')) ?? newest(sales)
}

export function activePayment(referral: Referral): ReferralPayment | undefined {
  return referral.payments.find(payment => payment.voidedAt === null)
}

export interface PaymentReviewComparison {
  currentRewardCents: number
  paidCents: number
  /** Positive means a possible shortfall; negative means a possible overpayment. */
  differenceCents: number
}

/** Compare only the activation recorded in the payment snapshot. This does not create an amount due. */
export function paymentReviewComparison(state: ReferralState): PaymentReviewComparison | null {
  const { referral, sale, payment, status } = state
  if (status !== 'paid_review' || !payment || !sale || sale.id !== payment.saleId
    || sale.stage !== 'activated' || sale.activatedAt !== payment.activatedAt
    || referral.accountNumber !== payment.accountNumber || sale.lead.accountNumber !== payment.accountNumber
    || sale.packagePriceCents === null) return null
  const currentRewardCents = referralRewardCents(sale.packagePriceCents)
  if (currentRewardCents === null) return null
  return { currentRewardCents, paidCents: payment.amountCents, differenceCents: currentRewardCents - payment.amountCents }
}

export interface ReferralIndex {
  referrers: Map<string, Referrer>
  sales: Map<string, Sale>
  leads: Map<string, Lead>
  queue: QueueIndex
}

/** Build once for a list so large workspaces don't rescan every sale and lead per referral. */
export function createReferralIndex(workspace: Workspace): ReferralIndex {
  const sales = new Map<string, Sale>()
  for (const sale of workspace.sales) {
    const account = sale.lead.accountNumber
    const previous = sales.get(account)
    if (!previous || (previous.stage === 'declined' && sale.stage !== 'declined')
      || ((previous.stage === 'declined') === (sale.stage === 'declined') && sale.updatedAt > previous.updatedAt)) sales.set(account, sale)
  }
  const leads = new Map(workspace.leads.map(lead => [lead.accountNumber, lead]))
  for (const callback of workspace.callbacks) if (!leads.has(callback.lead.accountNumber)) leads.set(callback.lead.accountNumber, callback.lead)
  return { sales, leads, referrers: new Map(workspace.referrers.map(referrer => [referrer.id, referrer])), queue: createQueueIndex(workspace) }
}

/** Derive eligibility from the current sale, never from a manual referral status. */
export function referralState(workspace: Workspace, referral: Referral, now: Date, index?: ReferralIndex): ReferralState {
  const referrer = (index ? index.referrers.get(referral.referrerId) : workspace.referrers.find(item => item.id === referral.referrerId))!
  const account = referral.accountNumber
  const sale = index ? (account ? index.sales.get(account) : undefined) : referralSale(workspace, referral)
  const lead = account ? (index ? index.leads.get(account) : workspace.leads.find(item => item.accountNumber === account)
    ?? workspace.callbacks.find(item => item.lead.accountNumber === account)?.lead) ?? sale?.lead : undefined
  const payment = activePayment(referral)
  const base = { referral, referrer, sale, lead, leadReadiness: undefined as Readiness | undefined, payment, dueCents: 0 }

  if (payment) {
    // Keep what was actually paid even if the underlying activation is changed or deleted.
    const matches = sale?.id === payment.saleId && sale.stage === 'activated'
      && sale.activatedAt === payment.activatedAt && sale.packagePriceCents === payment.packagePriceCents
      && sale.packageName === payment.packageName && referral.accountNumber === payment.accountNumber
    return { ...base, status: matches ? 'paid' : 'paid_review' }
  }
  if (!referral.accountNumber) return { ...base, status: 'needs_link' }
  if (sale) {
    if (sale.stage === 'credit_vetting' || sale.stage === 'pending_confirmation' || sale.stage === 'declined') return { ...base, status: sale.stage }
    if (sale.packagePriceCents === null) return { ...base, status: 'needs_price' }
    const reward = referralRewardCents(sale.packagePriceCents)
    return reward === null ? { ...base, status: 'needs_price' } : { ...base, status: 'ready', dueCents: reward }
  }
  const profile = workspace.profiles[referral.accountNumber]
  if (profile?.excludedReason) return { ...base, status: 'excluded' }
  if (profile?.doNotCall) return { ...base, status: 'not_interested' }
  if (!lead) return { ...base, status: 'not_in_list' }
  const leadState = readiness(workspace, lead, now, index?.queue)
  if (leadState === 'age_review' || leadState === 'excluded' || leadState === 'not_interested') return { ...base, leadReadiness: leadState, status: leadState }
  if (leadState === 'sale_recorded') return { ...base, leadReadiness: leadState, status: 'sale_missing' }
  return { ...base, leadReadiness: leadState, status: 'awaiting_sale' }
}

export interface ReferralDetails {
  referrerId: string
  customerName: string
  customerContact: string
  accountNumber: string | null
}

export const REFERRER_NAME_LIMIT = 120
export const REFERRER_CONTACT_LIMIT = 160
export const REFERRER_NOTES_LIMIT = 600

const validName = (value: string) => !!value.trim() && value.trim().length <= REFERRER_NAME_LIMIT
const validContact = (value: string) => value.trim().length <= REFERRER_CONTACT_LIMIT
const validNotes = (value: string) => value.trim().length <= REFERRER_NOTES_LIMIT

/** Names are compared loosely so "Nandi Molefe" and "nandi  molefe" count as the same person. */
export function normalizedReferrerName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** A likely duplicate is reported rather than silently merged, because two people can share a name. */
export function referrerNameMatch(workspace: Workspace, name: string, exceptId?: string): Referrer | undefined {
  const normalized = normalizedReferrerName(name)
  if (!normalized) return undefined
  return workspace.referrers.find(referrer => referrer.id !== exceptId && normalizedReferrerName(referrer.name) === normalized)
}

export function addReferrer(workspace: Workspace, name: string, contact: string, now: Date, notes = ''): Workspace {
  if (!validName(name) || !validContact(contact) || !validNotes(notes)) return workspace
  const at = now.toISOString()
  const referrer: Referrer = {
    id: makeId(), name: name.trim(), contact: contact.trim(), notes: notes.trim(),
    archivedAt: null, createdAt: at, updatedAt: at,
  }
  return { ...workspace, referrers: [...workspace.referrers, referrer] }
}

export function editReferrer(workspace: Workspace, id: string, name: string, contact: string, notes = '', now = new Date()): Workspace {
  const existing = workspace.referrers.find(referrer => referrer.id === id)
  if (!existing || !validName(name) || !validContact(contact) || !validNotes(notes)) return workspace
  return {
    ...workspace,
    referrers: workspace.referrers.map(referrer => referrer.id === id ? {
      ...referrer, name: name.trim(), contact: contact.trim(), notes: notes.trim(), updatedAt: now.toISOString(),
    } : referrer),
  }
}

/** Archiving keeps every referral and payment intact; it only stops the person being chosen again. */
export function setReferrerArchived(workspace: Workspace, id: string, archived: boolean, now: Date): Workspace {
  const existing = workspace.referrers.find(referrer => referrer.id === id)
  if (!existing || (existing.archivedAt !== null) === archived) return workspace
  return {
    ...workspace,
    referrers: workspace.referrers.map(referrer => referrer.id === id ? {
      ...referrer, archivedAt: archived ? now.toISOString() : null, updatedAt: now.toISOString(),
    } : referrer),
  }
}

export function removeReferrer(workspace: Workspace, id: string): Workspace {
  if (workspace.referrals.some(referral => referral.referrerId === id) || !workspace.referrers.some(referrer => referrer.id === id)) return workspace
  return { ...workspace, referrers: workspace.referrers.filter(referrer => referrer.id !== id) }
}

export interface ReferrerTotals {
  referralCount: number
  /** Referrals still somewhere in the pipeline, excluding paid, declined and attention-only records. */
  activeCount: number
  readyCount: number
  attentionCount: number
  dueCents: number
  paidCents: number
  lastReferralAt: string | null
  lastPaymentAt: string | null
}

/** A person with no referrals, so totals can be read without a lookup that might miss. */
export const EMPTY_REFERRER_TOTALS: ReferrerTotals = {
  referralCount: 0, activeCount: 0, readyCount: 0, attentionCount: 0, dueCents: 0, paidCents: 0, lastReferralAt: null, lastPaymentAt: null,
}

/** One pass over derived referral states, so the referrer list does not rescan sales per person. */
export function summariseReferrers(workspace: Workspace, states: ReferralState[]): Map<string, ReferrerTotals> {
  const totals = new Map<string, ReferrerTotals>()
  for (const referrer of workspace.referrers) {
    totals.set(referrer.id, {
      referralCount: 0, activeCount: 0, readyCount: 0, attentionCount: 0,
      dueCents: 0, paidCents: 0, lastReferralAt: null, lastPaymentAt: null,
    })
  }
  for (const state of states) {
    const total = totals.get(state.referrer.id)
    if (!total) continue
    total.referralCount++
    total.dueCents += state.dueCents
    total.paidCents += state.payment?.amountCents ?? 0
    if (state.status === 'ready') total.readyCount++
    if (referralAttentionStatuses.includes(state.status)) total.attentionCount++
    if (!['paid', 'paid_review', 'declined', 'not_interested'].includes(state.status)) total.activeCount++
    if (!total.lastReferralAt || state.referral.createdAt > total.lastReferralAt) total.lastReferralAt = state.referral.createdAt
    const paidAt = state.payment?.paidAt
    if (paidAt && (!total.lastPaymentAt || paidAt > total.lastPaymentAt)) total.lastPaymentAt = paidAt
  }
  return totals
}

/** One attributed referral per account. Name-only referrals can be linked later. */
export function saveReferral(workspace: Workspace, details: ReferralDetails, now: Date, id?: string): Workspace {
  const previous = id ? workspace.referrals.find(referral => referral.id === id) : undefined
  const accountNumber = details.accountNumber?.trim().toUpperCase() || null
  const referrer = workspace.referrers.find(item => item.id === details.referrerId)
  // An archived person keeps the referrals they already made but cannot be chosen for new ones.
  if (!referrer || (referrer.archivedAt !== null && previous?.referrerId !== referrer.id)) return workspace
  if ((id && !previous) || !workspace.referrers.some(referrer => referrer.id === details.referrerId)
    || !validName(details.customerName) || !validContact(details.customerContact)
    || (accountNumber !== null && !/^5-\d+$/.test(accountNumber))
    || (accountNumber !== null && workspace.referrals.some(referral => referral.id !== id && referral.accountNumber === accountNumber))) return workspace
  // A recorded payment cannot be silently reassigned. Corrected snapshots retain their original identity.
  if (previous && activePayment(previous) && (previous.referrerId !== details.referrerId || previous.accountNumber !== accountNumber)) return workspace
  const referral: Referral = {
    id: previous?.id ?? makeId(), referrerId: details.referrerId, customerName: details.customerName.trim(),
    customerContact: details.customerContact.trim(), accountNumber, createdAt: previous?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(), payments: previous?.payments ?? [],
  }
  return { ...workspace, referrals: previous ? workspace.referrals.map(item => item.id === id ? referral : item) : [referral, ...workspace.referrals] }
}

export function removeReferral(workspace: Workspace, id: string): Workspace {
  const referral = workspace.referrals.find(item => item.id === id)
  // Avoid losing financial history or making the same customer payable again by mistake.
  if (!referral || referral.payments.length) return workspace
  return { ...workspace, referrals: workspace.referrals.filter(item => item.id !== id) }
}

/** Put a referred customer in the normal queue, never bypassing age or contact protections. */
export function addReferralToLeads(workspace: Workspace, id: string, now: Date): Workspace {
  const referral = workspace.referrals.find(item => item.id === id)
  const account = referral?.accountNumber
  if (!referral || !account || workspace.leads.some(lead => lead.accountNumber === account)
    || workspace.sales.some(sale => sale.lead.accountNumber === account)
    || workspace.profiles[account]?.excludedReason || workspace.profiles[account]?.doNotCall) return workspace
  const existing = workspace.callbacks.find(callback => callback.lead.accountNumber === account)?.lead
  const lead: Lead = existing ?? {
    accountNumber: account, name: referral.customerName, customerId: '', sourceStatus: 'Unknown',
    listDate: null, importedAt: now.toISOString(), ageVerified: false,
  }
  if (exclusionReason(lead, now)) return workspace
  return { ...workspace, leads: [...workspace.leads, lead] }
}

export interface PaymentExpectation {
  referrerId: string
  referrerName: string
  referrerContact: string
  customerName: string
  accountNumber: string
  saleId: string
  activatedAt: string
  packageName: string
  packagePriceCents: number
  amountCents: number
}

/** Record a manual payment once, rechecking the facts shown in the confirmation dialog. */
export function markReferralPaid(workspace: Workspace, id: string, now: Date, expected?: PaymentExpectation): Workspace {
  const referral = workspace.referrals.find(item => item.id === id)
  if (!referral) return workspace
  const state = referralState(workspace, referral, now)
  const sale = state.sale
  if (state.status !== 'ready' || !sale || sale.packagePriceCents === null || !sale.activatedAt || !referral.accountNumber) return workspace
  if (expected && (expected.referrerId !== referral.referrerId || expected.referrerName !== state.referrer.name
    || expected.referrerContact !== state.referrer.contact || expected.customerName !== referral.customerName
    || expected.accountNumber !== referral.accountNumber || expected.saleId !== sale.id
    || expected.activatedAt !== sale.activatedAt || expected.packageName !== sale.packageName
    || expected.packagePriceCents !== sale.packagePriceCents || expected.amountCents !== state.dueCents)) return workspace
  const payment: ReferralPayment = {
    id: makeId(), paidAt: now.toISOString(), voidedAt: null, saleId: sale.id, accountNumber: referral.accountNumber,
    customerName: referral.customerName, referrerName: state.referrer.name, packageName: sale.packageName,
    packagePriceCents: sale.packagePriceCents, activatedAt: sale.activatedAt, amountCents: state.dueCents,
  }
  return { ...workspace, referrals: workspace.referrals.map(item => item.id === id ? { ...item, updatedAt: now.toISOString(), payments: [...item.payments, payment] } : item) }
}

/** Correct an erroneous mark only; this does not reverse a real-world transfer. */
export function voidReferralPayment(workspace: Workspace, referralId: string, paymentId: string, now: Date): Workspace {
  const referral = workspace.referrals.find(item => item.id === referralId)
  if (!referral || !referral.payments.some(payment => payment.id === paymentId && payment.voidedAt === null)) return workspace
  return { ...workspace, referrals: workspace.referrals.map(item => item.id === referralId ? {
    ...item, updatedAt: now.toISOString(), payments: item.payments.map(payment => payment.id === paymentId ? { ...payment, voidedAt: now.toISOString() } : payment),
  } : item) }
}
