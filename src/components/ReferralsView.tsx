import { useMemo, useState } from 'react'
import { Archive, ArrowRight, ArchiveRestore, Check, ClipboardCopy, Download, Link2, NotebookPen, Pencil, Plus, Search, Trash2, UsersRound, Wallet, X } from 'lucide-react'
import { formatDate } from '../domain/dates'
import { formatRand } from '../domain/money'
import { payoutSheet, payoutSheetCsv, payoutSheetText, waitingDays, waitingLabel } from '../domain/payouts'
import { createReferralIndex, EMPTY_REFERRER_TOTALS, paymentReviewComparison, referralAttentionStatuses, referralState, referralStatusLabel, referralStatusTone, summariseReferrers, type ReferralState, type ReferralStatus, type ReferrerTotals } from '../domain/referrals'
import type { Lead, Referral, ReferralPayment, Referrer, Sale, Workspace } from '../domain/types'
import { EmptyState, Initials, StatusPill } from './ui'

const priority: Record<ReferralStatus, number> = {
  ready: 0, needs_price: 1, paid_review: 2, needs_link: 3, not_in_list: 4, age_review: 5, excluded: 6, sale_missing: 6,
  credit_vetting: 7, pending_confirmation: 7, awaiting_sale: 7, not_interested: 8, declined: 8, paid: 9,
}
type Filter = 'all' | 'progress' | 'ready' | 'attention' | 'paid' | 'declined'

function matchesFilter(state: ReferralState, filter: Filter): boolean {
  if (filter === 'all') return true
  if (filter === 'ready') return state.status === 'ready'
  if (filter === 'attention') return referralAttentionStatuses.includes(state.status)
  if (filter === 'paid') return state.status === 'paid' || state.status === 'paid_review'
  if (filter === 'declined') return state.status === 'declined'
  return !['ready', 'paid', 'paid_review', 'declined'].includes(state.status)
}

type ReferrerFilter = 'active' | 'balance' | 'archived' | 'all'

/** Anyone with money waiting first, then the busiest, then a stable alphabetical order. */
function referrersFor(workspace: Workspace, totals: Map<string, ReferrerTotals>, query: string, filter: ReferrerFilter): Referrer[] {
  const normalized = query.trim().toLowerCase()
  return workspace.referrers
    .filter(referrer => {
      const total = totals.get(referrer.id) ?? EMPTY_REFERRER_TOTALS
      if (filter === 'active' && referrer.archivedAt) return false
      if (filter === 'archived' && !referrer.archivedAt) return false
      if (filter === 'balance' && (!!referrer.archivedAt || (!total.dueCents && !total.readyCount))) return false
      return !normalized || [referrer.name, referrer.contact, referrer.notes].some(value => value.toLowerCase().includes(normalized))
    })
    .sort((a, b) => {
      const totalA = totals.get(a.id) ?? EMPTY_REFERRER_TOTALS
      const totalB = totals.get(b.id) ?? EMPTY_REFERRER_TOTALS
      return totalB.readyCount - totalA.readyCount || totalB.dueCents - totalA.dueCents || totalB.referralCount - totalA.referralCount
        || a.name.localeCompare(b.name)
    })
}

function referrerSummary(totals: ReferrerTotals): string {
  if (!totals.referralCount) return 'No referrals yet'
  const parts = [`${totals.activeCount} in progress`]
  if (totals.readyCount) parts.push(`${totals.readyCount} ready to pay`)
  if (totals.attentionCount) parts.push(`${totals.attentionCount} need attention`)
  return parts.join(' · ')
}

function referrerEmptyMessage(filter: ReferrerFilter, query: string): string {
  if (query.trim()) return 'No referrers match that search. Try a name, contact or note.'
  if (filter === 'archived') return 'Nobody is archived. Archiving stops new referrals without removing anyone.'
  if (filter === 'balance') return 'Nobody is owed money right now. Rewards appear here once a referral activates.'
  return 'Your referrers and their totals will appear here.'
}

/** Says how long a payable reward has been waiting, so an unpaid one is never invisible. */
function rewardNote(payment: ReferralPayment | undefined, dueCents: number, activatedAt: string | undefined, now: Date): string {
  if (payment) return `Paid ${formatDate(payment.paidAt, { day: 'numeric', month: 'short', year: 'numeric' })}`
  if (!dueCents) return 'Not due yet'
  if (!activatedAt) return 'Due after activation'
  const days = waitingDays(activatedAt, now)
  return days === 0 ? 'Ready since today' : `Ready for ${waitingLabel(days)}`
}

function ReferralRow({ state, now, onEdit, onRemove, onAddToLeads, onVerify, onCall, onEditSale, onPay, onHistory, onOpenCustomer }: {
  state: ReferralState; now: Date; onEdit: (referral: Referral) => void; onRemove: (referral: Referral) => void;
  onAddToLeads: (referral: Referral) => void; onVerify: (lead: Lead) => void; onCall: (lead: Lead, override: boolean) => void; onEditSale: (sale: Sale) => void;
  onPay: (state: ReferralState) => void; onHistory: (referral: Referral) => void; onOpenCustomer: (account: string) => void;
}) {
  const { referral, referrer, sale, lead, leadReadiness, payment, status } = state
  const account = referral.accountNumber
  const canCall = leadReadiness === 'ready' || leadReadiness === 'callback_due'
  const canOverride = leadReadiness === 'callback_scheduled' || leadReadiness === 'cooldown' || leadReadiness === 'daily_limit'
  const comparison = paymentReviewComparison(state)
  return <article className={`referral-row ${status === 'ready' ? 'referral-row-ready' : ''}`} aria-label={`Referral for ${referral.customerName}`}>
    <div className="referral-row-grid">
      <div className="referral-customer"><Initials name={referral.customerName} /><div><h3>{referral.customerName}</h3><small>{account ?? 'ACCOUNT NOT LINKED'}</small>{referral.customerContact && <small>{referral.customerContact}</small>}</div></div>
      <div className="referral-cell"><span className="referral-cell-label">REFERRED BY</span><strong>{referrer.name}</strong><small>{referrer.contact || 'No contact added'}</small></div>
      <div className="referral-cell referral-stage"><span className="referral-cell-label">PROGRESS</span><StatusPill tone={referralStatusTone(status)}>{referralStatusLabel(status)}</StatusPill></div>
      <div className="referral-cell referral-amount"><span className="referral-cell-label">REWARD</span><strong>{payment ? formatRand(payment.amountCents) : state.dueCents ? formatRand(state.dueCents) : '—'}</strong><small>{rewardNote(payment, state.dueCents, sale?.activatedAt ?? undefined, now)}</small></div>
    </div>
    {status === 'paid_review' && <div className="referral-review"><strong>Needs review.</strong>{comparison
      ? <span> Recalculated {formatRand(comparison.currentRewardCents)} · paid {formatRand(comparison.paidCents)}{comparison.differenceCents > 0 ? ` · shortfall ${formatRand(comparison.differenceCents)}` : comparison.differenceCents < 0 ? ` · overpaid ${formatRand(-comparison.differenceCents)}` : ' · unchanged'}.</span>
      : <span> No comparable price on the activation.</span>}</div>}
    <div className="referral-row-bottom">
      <div className="referral-row-actions">
        {status === 'needs_link' && <button className="text-action" onClick={() => onEdit(referral)}><Link2 size={13} /> LINK ACCOUNT</button>}
        {status === 'not_in_list' && <button className="text-action" onClick={() => onAddToLeads(referral)}><Plus size={13} /> ADD TO LEADS</button>}
        {status === 'age_review' && lead && <button className="text-action" onClick={() => onVerify(lead)}>VERIFY AGE <ArrowRight size={13} /></button>}
        {status === 'awaiting_sale' && lead && (canCall || canOverride) && <button className="text-action" onClick={() => onCall(lead, !!canOverride)}>{canOverride ? 'CALL ANYWAY' : 'CALL'} <ArrowRight size={13} /></button>}
        {status === 'needs_price' && sale && <button className="text-action" onClick={() => onEditSale(sale)}>ADD PRICE <ArrowRight size={13} /></button>}
        {status === 'ready' && <button className="button button-primary button-small" onClick={() => onPay(state)}><Check size={14} /> MARK PAID</button>}
        {referral.payments.length > 0 && <button className="text-action" onClick={() => onHistory(referral)}>PAYMENT HISTORY</button>}
        {lead && account && <button className="icon-button" onClick={() => onOpenCustomer(account)} aria-label={`Notes and history for ${referral.customerName}`} title="Customer notes & history"><NotebookPen size={15} /></button>}
        <button className="icon-button" onClick={() => onEdit(referral)} aria-label={`Edit referral for ${referral.customerName}`} title="Edit referral"><Pencil size={15} /></button>
        {!referral.payments.length && <button className="icon-button row-delete" onClick={() => onRemove(referral)} aria-label={`Delete referral for ${referral.customerName}`} title="Delete referral"><Trash2 size={15} /></button>}
      </div>
    </div>
  </article>
}

/** The money view: who is owed what right now, oldest reward first, with a sheet to send on. */
function PayoutSection({ sheet, now, onCopy, onExport, onStatement }: {
  sheet: ReturnType<typeof payoutSheet>; now: Date;
  onCopy: (text: string) => void; onExport: (csv: string) => void; onStatement: (referrerId: string) => void;
}) {
  const owed = !!sheet.lines.length
  return <section className="referral-section referral-payout-section" aria-labelledby="payouts-heading">
    <div className="referral-section-heading">
      <div>
        <h2 id="payouts-heading">Payouts <span>{String(sheet.lines.length).padStart(2, '0')}</span></h2>
        <p>What you owe right now, by person. Send the money yourself, then mark each referral paid.</p>
      </div>
      <div className="referral-controls">
        <button className="button button-outline button-small" onClick={() => onCopy(payoutSheetText(sheet, now))} disabled={!owed}><ClipboardCopy size={14} /> COPY SHEET</button>
        <button className="button button-outline button-small" onClick={() => onExport(payoutSheetCsv(sheet))} disabled={!owed}><Download size={14} /> EXPORT CSV</button>
      </div>
    </div>
    {owed ? <>
      <div className="payout-grid">{sheet.groups.map(group => <article className="payout-card" key={group.referrerId} aria-label={`Payout to ${group.referrerName}`}>
        <div className="payout-card-head">
          <Initials name={group.referrerName} />
          <div><h3>{group.referrerName}</h3><p>{group.referrerContact || 'No contact added'}</p></div>
          <strong>{formatRand(group.amountCents)}</strong>
        </div>
        <ul className="payout-lines">{group.lines.map(line => <li key={line.referralId}>
          <div className="payout-line-person"><span>{line.customerName}</span><small>{line.accountNumber} · {line.packageName}</small></div>
          <div className="payout-line-money"><strong>{formatRand(line.amountCents)}</strong><small>{line.waitingDays ? `waiting ${waitingLabel(line.waitingDays)}` : 'activated today'}</small></div>
        </li>)}</ul>
        <div className="payout-card-foot">
          <span>{group.lines.length} ready · longest wait {waitingLabel(group.longestWaitDays)}</span>
          <button className="text-action" onClick={() => onStatement(group.referrerId)} aria-label={`Open statement for ${group.referrerName}`}>STATEMENT <ArrowRight size={12} /></button>
        </div>
      </article>)}</div>
      <div className="payout-foot">
        <span>TOTAL DUE <strong>{formatRand(sheet.totalCents)}</strong></span>
        {sheet.oldestActivatedAt && <span>OLDEST ACTIVATION {formatDate(sheet.oldestActivatedAt).toUpperCase()}</span>}
      </div>
    </> : <div className="referrer-empty">Nothing is owed right now. A reward appears here as soon as a referred customer activates with a known price.</div>}
  </section>
}

export function ReferralsView({ workspace, now, onAdd, onEdit, onRemove, onAddToLeads, onVerify, onCall, onEditSale, onPay, onHistory, onAddReferrer, onEditReferrer, onArchiveReferrer, onRemoveReferrer, onOpenCustomer, onCopyPayout, onExportPayout, onStatement }: {
  workspace: Workspace; now: Date; onAdd: () => void; onEdit: (referral: Referral) => void; onRemove: (referral: Referral) => void;
  onAddToLeads: (referral: Referral) => void; onVerify: (lead: Lead) => void; onCall: (lead: Lead, override: boolean) => void; onEditSale: (sale: Sale) => void;
  onPay: (state: ReferralState) => void; onHistory: (referral: Referral) => void;
  onAddReferrer: () => void; onEditReferrer: (referrer: Referrer) => void; onArchiveReferrer: (referrer: Referrer, archived: boolean) => void;
  onRemoveReferrer: (referrer: Referrer) => void; onOpenCustomer: (account: string) => void;
  onCopyPayout: (text: string) => void; onExportPayout: (csv: string) => void; onStatement: (referrerId: string) => void;
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(0)
  const [referrerQuery, setReferrerQuery] = useState('')
  const [referrerFilter, setReferrerFilter] = useState<ReferrerFilter>('active')
  const [referrerId, setReferrerId] = useState<string | null>(null)
  const states = useMemo(() => {
    const index = createReferralIndex(workspace)
    return workspace.referrals.map(referral => referralState(workspace, referral, now, index))
  }, [workspace, now])
  const paid = states.filter(state => state.payment)
  const attention = states.filter(state => referralAttentionStatuses.includes(state.status))
  const inProgress = states.filter(state => matchesFilter(state, 'progress'))
  const paidCents = paid.reduce((sum, state) => sum + (state.payment?.amountCents ?? 0), 0)
  const totalsByReferrer = summariseReferrers(workspace, states)
  // The headline "ready to pay" figure and the payout sheet are the same calculation, never two.
  const sheet = useMemo(() => payoutSheet(states, now), [states, now])
  const visibleReferrers = referrersFor(workspace, totalsByReferrer, referrerQuery, referrerFilter)
  const selectedReferrer = referrerId ? workspace.referrers.find(item => item.id === referrerId) : undefined
  const normalizedQuery = query.trim().toLowerCase()
  const filtered = states.filter(state => (!referrerId || state.referrer.id === referrerId) && matchesFilter(state, filter) && [state.referral.customerName, state.referral.accountNumber, state.referral.customerContact, state.referrer.name, state.referrer.contact, state.sale?.packageName].some(value => value?.toLowerCase().includes(normalizedQuery)))
    .sort((a, b) => priority[a.status] - priority[b.status] || b.referral.createdAt.localeCompare(a.referral.createdAt))
  const pageSize = 30
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const visible = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

  return <>
    <div className="page-heading view-heading referral-heading"><div><div className="eyebrow referral-eyebrow"><span className="eyebrow-line" /> YOUR NETWORK</div><h1>Referrals</h1></div><button className="button button-primary" onClick={onAdd}><Plus size={16} /> ADD REFERRAL</button></div>

    <section className="referral-metrics" aria-label="Referral summary">
      <div className="referral-metric metric-due"><span>READY TO PAY</span><strong>{formatRand(sheet.totalCents)}</strong><small>{sheet.lines.length} ready</small><Wallet size={17} /></div>
      <div className="referral-metric"><span>IN PROGRESS</span><strong>{String(inProgress.length).padStart(2, '0')}</strong><small /><UsersRound size={17} /></div>
      <div className="referral-metric"><span>NEEDS ATTENTION</span><strong>{String(attention.length).padStart(2, '0')}</strong><small /><Link2 size={17} /></div>
      <div className="referral-metric"><span>PAID TO DATE</span><strong>{formatRand(paidCents)}</strong><small>{paid.length} paid</small><Check size={17} /></div>
    </section>

    <section className="referral-section" aria-labelledby="referral-tracker-heading">
      <div className="referral-section-heading"><div><h2 id="referral-tracker-heading">Referred customers <span>{String(states.length).padStart(2, '0')}</span></h2>{selectedReferrer && <button className="referrer-scope" onClick={() => { setReferrerId(null); setPage(0) }}>SHOWING {selectedReferrer.name.toUpperCase()} <X size={12} /> <span className="sr-only">Clear referrer filter</span></button>}</div><div className="referral-controls"><label className="search-field"><Search size={16} /><span className="sr-only">Search referrals</span><input value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} placeholder="Search referrals" /></label><label className="period-field"><span className="sr-only">Filter referrals</span><select value={filter} onChange={event => { setFilter(event.target.value as Filter); setPage(0) }}><option value="all">ALL STATUSES</option><option value="progress">IN PROGRESS</option><option value="ready">READY TO PAY</option><option value="attention">NEEDS ATTENTION</option><option value="paid">PAID</option><option value="declined">DECLINED</option></select></label></div></div>
      {!states.length ? <div className="table-empty referral-empty"><EmptyState title="No referrals yet." action={<button className="button button-primary" onClick={onAdd}>ADD REFERRAL <ArrowRight size={15} /></button>}>Add who referred the customer, and optionally their account number.</EmptyState></div> : !filtered.length ? <div className="table-empty referral-empty"><EmptyState title="No matching referrals.">Try a different search or status.</EmptyState></div> : <div className="referral-list">{visible.map(state => <ReferralRow key={state.referral.id} state={state} now={now} onEdit={onEdit} onRemove={onRemove} onAddToLeads={onAddToLeads} onVerify={onVerify} onCall={onCall} onEditSale={onEditSale} onPay={onPay} onHistory={onHistory} onOpenCustomer={onOpenCustomer} />)}</div>}
      <div className="referral-list-foot"><span>SHOWING {filtered.length ? `${currentPage * pageSize + 1}–${Math.min((currentPage + 1) * pageSize, filtered.length)}` : '0'} OF {filtered.length} REFERRALS</span>{pageCount > 1 ? <div className="pagination"><button onClick={() => setPage(currentPage - 1)} disabled={currentPage === 0} aria-label="Previous referrals page">PREV</button><span>{currentPage + 1} / {pageCount}</span><button onClick={() => setPage(currentPage + 1)} disabled={currentPage === pageCount - 1} aria-label="Next referrals page">NEXT</button></div> : <span />}</div>
    </section>

    {!!states.length && <PayoutSection sheet={sheet} now={now} onCopy={onCopyPayout} onExport={onExportPayout} onStatement={onStatement} />}

    <section className="referral-section referral-people-section" aria-labelledby="referrers-heading">
      <div className="referral-section-heading">
        <div><h2 id="referrers-heading">Referrers <span>{String(workspace.referrers.length).padStart(2, '0')}</span></h2></div>
        <button className="button button-outline button-small" onClick={onAddReferrer}><Plus size={14} /> ADD REFERRER</button>
      </div>
      {!!workspace.referrers.length && <div className="referrer-controls">
        <label className="search-field"><Search size={16} /><span className="sr-only">Search referrers</span><input value={referrerQuery} onChange={event => setReferrerQuery(event.target.value)} placeholder="Search referrers" /></label>
        <label className="period-field"><span className="sr-only">Filter referrers</span><select value={referrerFilter} onChange={event => setReferrerFilter(event.target.value as ReferrerFilter)}><option value="active">ACTIVE PEOPLE</option><option value="balance">WITH BALANCE</option><option value="archived">ARCHIVED</option><option value="all">EVERYONE</option></select></label>
      </div>}
      {workspace.referrers.length ? (visibleReferrers.length ? <div className="referrer-grid">{visibleReferrers.map(referrer => {
        const totals = totalsByReferrer.get(referrer.id) ?? EMPTY_REFERRER_TOTALS
        const archived = !!referrer.archivedAt
        return <article className={`referrer-card ${archived ? 'referrer-card-archived' : ''}`} key={referrer.id}>
          <div className="referrer-card-head">
            <Initials name={referrer.name} />
            <div><h3 className="referrer-name">{referrer.name}</h3><p>{referrer.contact || 'No contact added'}</p>{archived && <span className="referrer-badge">ARCHIVED</span>}</div>
            <button className="icon-button" onClick={() => onEditReferrer(referrer)} aria-label={`Edit referrer ${referrer.name}`} title="Edit referrer"><Pencil size={14} /></button>
            <button className="icon-button" onClick={() => onArchiveReferrer(referrer, !archived)} aria-label={`${archived ? 'Restore' : 'Archive'} referrer ${referrer.name}`} title={archived ? 'Restore referrer' : 'Archive referrer'}>{archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}</button>
            {!totals.referralCount && <button className="icon-button row-delete" onClick={() => onRemoveReferrer(referrer)} aria-label={`Delete referrer ${referrer.name}`} title="Delete referrer"><Trash2 size={14} /></button>}
          </div>
          {referrer.notes && <p className="referrer-card-note">{referrer.notes}</p>}
          <div className="referrer-card-totals">
            <div><span>REFERRALS</span><strong>{String(totals.referralCount).padStart(2, '0')}</strong></div>
            <div><span>TO PAY</span><strong>{formatRand(totals.dueCents)}</strong></div>
            <div><span>PAID</span><strong>{formatRand(totals.paidCents)}</strong></div>
          </div>
          <div className="referrer-card-foot">
            <span>{referrerSummary(totals)}</span>
            <div className="referrer-card-actions">
              {!!totals.referralCount && <button className="text-action" onClick={() => { setReferrerId(referrer.id); setFilter('all'); setPage(0); setQuery('') }}>VIEW REFERRALS <ArrowRight size={12} /></button>}
              <button className="text-action" onClick={() => onStatement(referrer.id)} aria-label={`Open statement for ${referrer.name}`}>STATEMENT</button>
            </div>
          </div>
        </article>
      })}</div> : <div className="referrer-empty">{referrerEmptyMessage(referrerFilter, referrerQuery)}</div>) : <div className="referrer-empty">No referrers yet. Add the person who introduced your first customer, or add them while capturing a referral.</div>}
    </section>
  </>
}
