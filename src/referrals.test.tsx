import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { addReferrer, markReferralPaid, saveReferral } from './domain/referrals'
import { STORAGE_KEY } from './domain/storage'
import { emptyProfile, makeLead } from './domain/testFixtures'
import { createEmptyWorkspace, editSale, recordSale, updateSaleStage } from './domain/workspace'

const dialog = () => within(screen.getByRole('dialog'))
const referralRow = (name: string) => within(screen.getByRole('article', { name: `Referral for ${name}` }))
const openReferrals = () => fireEvent.click(screen.getByRole('button', { name: /Referrals/ }))
const cleanWorkspace = () => {
  const workspace = createEmptyWorkspace(new Date())
  workspace.settings.autoCopy = false
  localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace))
}

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
})

describe('referral workflow', () => {
  it('starts a real workspace before a first referral so a later import cannot erase it as sample data', () => {
    render(<App />)
    openReferrals()
    fireEvent.click(screen.getByRole('button', { name: 'ADD REFERRAL' }))
    expect(dialog().getByText(/will not be discarded when you import/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'CLEAR SAMPLE & CONTINUE' }))
    fireEvent.change(dialog().getByLabelText(/REFERRER NAME/), { target: { value: 'Real Referrer' } })
    fireEvent.change(dialog().getByLabelText(/CUSTOMER NAME/), { target: { value: 'Real Customer' } })
    fireEvent.click(dialog().getByRole('button', { name: 'ADD REFERRAL' }))
    fireEvent.click(screen.getByRole('button', { name: 'IMPORT LEADS' }))
    fireEvent.change(dialog().getByLabelText(/PASTE YOUR LEAD LIST/), { target: { value: 'Another Person Prospect Consumer 5-987 9001010000000' } })
    fireEvent.click(dialog().getByRole('button', { name: 'IMPORT LEADS' }))
    openReferrals()
    expect(referralRow('Real Customer').getByText('Real Referrer')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).isDemo).toBe(false)
  })

  it('captures an introduction, links it to the calling desk, and pays only after activation', () => {
    cleanWorkspace()
    const { unmount } = render(<App />)
    openReferrals()
    fireEvent.click(screen.getAllByRole('button', { name: 'ADD REFERRAL' })[0])
    fireEvent.change(dialog().getByLabelText(/REFERRER NAME/), { target: { value: 'Nandi Example' } })
    fireEvent.change(dialog().getByLabelText(/REFERRER CONTACT/), { target: { value: '082 000 0101' } })
    fireEvent.change(dialog().getByLabelText(/CUSTOMER NAME/), { target: { value: 'New Customer' } })
    fireEvent.change(dialog().getByLabelText(/CUSTOMER CONTACT/), { target: { value: '082 000 0102' } })
    fireEvent.click(dialog().getByRole('button', { name: 'ADD REFERRAL' }))
    expect(referralRow('New Customer').getByText('Needs account')).toBeInTheDocument()
    expect(referralRow('New Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()

    fireEvent.click(referralRow('New Customer').getByRole('button', { name: /LINK ACCOUNT/ }))
    fireEvent.change(dialog().getByLabelText(/CUSTOMER 5- ACCOUNT/), { target: { value: '5-555' } })
    fireEvent.click(dialog().getByRole('button', { name: 'SAVE CHANGES' }))
    expect(referralRow('New Customer').getByText('Not in lead list')).toBeInTheDocument()
    fireEvent.click(referralRow('New Customer').getByRole('button', { name: /ADD TO LEADS/ }))
    expect(dialog().getByText(/not active or archived/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /ADD TO LEADS/ }))
    expect(referralRow('New Customer').getByText('Age review needed')).toBeInTheDocument()
    fireEvent.click(referralRow('New Customer').getByRole('button', { name: /VERIFY AGE/ }))
    fireEvent.click(dialog().getByRole('button', { name: /YES, UNDER 60/ }))
    fireEvent.click(referralRow('New Customer').getByRole('button', { name: /^CALL/ }))
    expect(screen.getByRole('heading', { name: 'New Customer' })).toBeInTheDocument()
    expect(screen.getByText(/REFERRED BY Nandi Example/)).toBeInTheDocument()
    expect(screen.getByText(/082 000 0102/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Made a sale/ }))
    fireEvent.change(dialog().getByLabelText(/PACKAGE/), { target: { value: 'Everyday plan' } })
    fireEvent.change(dialog().getByLabelText(/DEAL PRICE/), { target: { value: '200.00' } })
    expect(dialog().getByText(/R20.00 only after activation/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /START CREDIT VETTING/ }))
    openReferrals()
    expect(referralRow('New Customer').getByText('Credit vetting')).toBeInTheDocument()
    expect(referralRow('New Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Sales pipeline/ }))
    fireEvent.click(screen.getByRole('button', { name: /VETTING APPROVED/ }))
    openReferrals()
    expect(referralRow('New Customer').getByText('Awaiting confirmation')).toBeInTheDocument()
    expect(referralRow('New Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Sales pipeline/ }))
    fireEvent.click(screen.getByRole('button', { name: /COMPLETE ACTIVATION/ }))
    expect(dialog().getByLabelText(/DEAL PRICE/)).toHaveValue('200.00')
    fireEvent.click(dialog().getByLabelText(/^ATT/))
    fireEvent.click(dialog().getByRole('button', { name: /COMPLETE ACTIVATION/ }))
    openReferrals()
    expect(referralRow('New Customer').getByText('Ready to pay')).toBeInTheDocument()
    expect(referralRow('New Customer').getByText('R20.00')).toBeInTheDocument()
    fireEvent.click(referralRow('New Customer').getByRole('button', { name: /MARK PAID/ }))
    expect(dialog().getByText(/after you have sent the money yourself/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'MARK AS PAID' }))
    expect(referralRow('New Customer').getByText('Paid', { selector: '.status-pill' })).toBeInTheDocument()
    expect(referralRow('New Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.referrals[0].payments).toMatchObject([{ amountCents: 2000, packagePriceCents: 20_000, voidedAt: null }])

    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Move New Customer back to confirmation' }))
    expect(dialog().getByText(/recorded referral payment stays/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'MOVE BACK' }))
    openReferrals()
    expect(referralRow('New Customer').getByText('Paid · review')).toBeInTheDocument()
    expect(referralRow('New Customer').getByText('No comparable price on the activation.')).toBeInTheDocument()
    expect(referralRow('New Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()
    fireEvent.click(referralRow('New Customer').getByRole('button', { name: 'PAYMENT HISTORY' }))
    expect(dialog().getByText(/Everyday plan/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /CORRECT PAID MARK/ }))
    expect(dialog().getByText(/does not reverse a real payment/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'CORRECT PAID MARK' }))
    expect(referralRow('New Customer').getByText('Awaiting confirmation')).toBeInTheDocument()
    const corrected = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(corrected.referrals[0].payments[0].voidedAt).toBeTruthy()
    unmount()
    render(<App />)
    openReferrals()
    expect(referralRow('New Customer').getByRole('button', { name: 'PAYMENT HISTORY' })).toBeInTheDocument()
    expect(referralRow('New Customer').getByText('Awaiting confirmation')).toBeInTheDocument()
  })

  it('handles an activated sale with no price, exact higher tier, reuse and duplicate account protection', () => {
    const now = new Date()
    const lead = makeLead('5-777', { name: 'Existing Customer' })
    let ws = { ...createEmptyWorkspace(now), leads: [lead] }
    ws.settings.autoCopy = false
    ws = recordSale(ws, lead, 'Unpriced plan', now)
    const saleId = ws.sales[0].id
    ws = updateSaleStage(ws, saleId, 'pending_confirmation', now)
    ws = updateSaleStage(ws, saleId, 'activated', now, 'Non-ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    openReferrals()
    fireEvent.click(screen.getAllByRole('button', { name: 'ADD REFERRAL' })[0])
    fireEvent.change(dialog().getByLabelText(/REFERRER NAME/), { target: { value: 'First Referrer' } })
    fireEvent.change(dialog().getByLabelText(/CUSTOMER NAME/), { target: { value: 'Existing Customer' } })
    fireEvent.change(dialog().getByLabelText(/CUSTOMER 5- ACCOUNT/), { target: { value: '5-777' } })
    fireEvent.click(dialog().getByRole('button', { name: 'ADD REFERRAL' }))
    expect(referralRow('Existing Customer').getByText('Needs price')).toBeInTheDocument()
    expect(referralRow('Existing Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()
    fireEvent.click(referralRow('Existing Customer').getByRole('button', { name: /ADD PRICE/ }))
    fireEvent.change(dialog().getByLabelText(/DEAL PRICE/), { target: { value: '200.001' } })
    expect(dialog().getByRole('button', { name: 'SAVE CHANGES' })).toBeDisabled()
    fireEvent.change(dialog().getByLabelText(/DEAL PRICE/), { target: { value: '200,01' } })
    fireEvent.click(dialog().getByRole('button', { name: 'SAVE CHANGES' }))
    expect(referralRow('Existing Customer').getByText('R30.00')).toBeInTheDocument()
    expect(referralRow('Existing Customer').getByText('Ready to pay')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'ADD REFERRAL' }))
    fireEvent.change(dialog().getByLabelText(/WHO REFERRED THEM/), { target: { value: JSON.parse(localStorage.getItem(STORAGE_KEY)!).referrers[0].id } })
    fireEvent.change(dialog().getByLabelText(/CUSTOMER NAME/), { target: { value: 'Same Account' } })
    fireEvent.change(dialog().getByLabelText(/CUSTOMER 5- ACCOUNT/), { target: { value: '5-777' } })
    expect(dialog().getByText(/already has a referral/)).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'ADD REFERRAL' })).toBeDisabled()
    fireEvent.change(dialog().getByLabelText(/CUSTOMER 5- ACCOUNT/), { target: { value: '' } })
    fireEvent.click(dialog().getByRole('button', { name: 'ADD REFERRAL' }))
    expect(referralRow('Same Account').getByText('First Referrer')).toBeInTheDocument()
    // The referrer card's own totals, not the payout card that now also names this person.
    expect(screen.getByRole('button', { name: 'Edit referrer First Referrer' }).closest('article')).toHaveTextContent('02')
  })

  it.each([
    { original: 20_000, edited: '200.01', paid: 'R20.00', recalculated: 'R30.00', result: 'shortfall R10.00' },
    { original: 20_001, edited: '200.00', paid: 'R30.00', recalculated: 'R20.00', result: 'overpaid R10.00' },
    { original: 20_000, edited: '199.99', paid: 'R20.00', recalculated: 'R20.00', result: 'unchanged' },
  ])('reviews a changed package price: $result', ({ original, edited, paid, recalculated, result }) => {
    const now = new Date()
    const lead = makeLead('5-779', { name: 'Price Review Customer' })
    let ws = { ...createEmptyWorkspace(now), leads: [lead] }
    ws = addReferrer(ws, 'Price Review Referrer', '', now)
    ws = saveReferral(ws, { referrerId: ws.referrers[0].id, customerName: lead.name, customerContact: '', accountNumber: lead.accountNumber }, now)
    ws = recordSale(ws, lead, 'Original deal', now, original)
    const saleId = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, saleId, 'pending_confirmation', now), saleId, 'activated', now, 'ATT')
    ws = markReferralPaid(ws, ws.referrals[0].id, now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))

    const { unmount } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit activation for Price Review Customer' }))
    expect(dialog().getByText(/Changing the package, price or activation date will flag it for review/)).toBeInTheDocument()
    fireEvent.change(dialog().getByLabelText(/DEAL PRICE/), { target: { value: edited } })
    fireEvent.click(dialog().getByRole('button', { name: 'SAVE CHANGES' }))
    openReferrals()

    const row = () => screen.getByRole('article', { name: 'Referral for Price Review Customer' })
    expect(row()).toHaveTextContent('Paid · review')
    expect(row()).toHaveTextContent(`Recalculated ${recalculated} · paid ${paid} · ${result}.`)
    expect(referralRow('Price Review Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()
    const summary = within(screen.getByRole('region', { name: 'Referral summary' }))
    expect(summary.getByText('READY TO PAY').parentElement).toHaveTextContent('R0.00')
    expect(summary.getByText('PAID TO DATE').parentElement).toHaveTextContent(paid)

    fireEvent.click(referralRow('Price Review Customer').getByRole('button', { name: 'PAYMENT HISTORY' }))
    expect(screen.getByRole('dialog')).toHaveTextContent(`Original deal · ${original === 20_000 ? 'R200.00' : 'R200.01'}`)
    expect(screen.getByRole('dialog')).toHaveTextContent(paid)
    fireEvent.click(dialog().getByRole('button', { name: 'DONE' }))
    unmount()
    render(<App />)
    openReferrals()
    expect(row()).toHaveTextContent(result)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).referrals[0].payments).toMatchObject([{ amountCents: original === 20_000 ? 2000 : 3000, packagePriceCents: original, voidedAt: null }])

    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit activation for Price Review Customer' }))
    fireEvent.change(dialog().getByLabelText(/DEAL PRICE/), { target: { value: original === 20_000 ? '200.00' : '200.01' } })
    fireEvent.click(dialog().getByRole('button', { name: 'SAVE CHANGES' }))
    openReferrals()
    expect(referralRow('Price Review Customer').getByText('Paid', { selector: '.status-pill' })).toBeInTheDocument()
    expect(row()).not.toHaveTextContent('Needs review')
    expect(referralRow('Price Review Customer').queryByRole('button', { name: /MARK PAID/ })).not.toBeInTheDocument()
  })

  it('does not add an absent referral if another tab marks the customer not interested', () => {
    const now = new Date()
    let ws = createEmptyWorkspace(now)
    ws = addReferrer(ws, 'Referrer', '', now)
    ws = saveReferral(ws, { referrerId: ws.referrers[0].id, customerName: 'Suppressed Customer', customerContact: '', accountNumber: '5-987' }, now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    openReferrals()
    fireEvent.click(referralRow('Suppressed Customer').getByRole('button', { name: 'ADD TO LEADS' }))
    const changed = { ...ws, profiles: { '5-987': { ...emptyProfile(), doNotCall: true } } }
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(changed) }))
    fireEvent.click(dialog().getByRole('button', { name: 'ADD TO LEADS' }))
    expect(screen.getByText(/be marked not interested/)).toBeInTheDocument()
    expect(referralRow('Suppressed Customer').getByText('Not interested')).toBeInTheDocument()
    expect(referralRow('Suppressed Customer').queryByRole('button', { name: 'ADD TO LEADS' })).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).leads).toEqual([])
  })

  it('paginates the referral tracker and resets pagination when searching', () => {
    const now = new Date()
    let ws = createEmptyWorkspace(now)
    ws = addReferrer(ws, 'Network Person', '', now)
    for (let index = 0; index < 35; index++) {
      ws = saveReferral(ws, { referrerId: ws.referrers[0].id, customerName: `Referral ${String(index).padStart(2, '0')}`, customerContact: '', accountNumber: null }, new Date(now.getTime() + index * 1000))
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    openReferrals()
    expect(screen.getAllByRole('article', { name: /^Referral for/ })).toHaveLength(30)
    fireEvent.click(screen.getByRole('button', { name: 'Next referrals page' }))
    expect(screen.getAllByRole('article', { name: /^Referral for/ })).toHaveLength(5)
    fireEvent.change(screen.getByLabelText('Search referrals'), { target: { value: 'Referral 34' } })
    expect(referralRow('Referral 34').getByText('Referral 34')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next referrals page' })).not.toBeInTheDocument()
  })

  it('warns when a paid mark cannot be saved and keeps it available for backup in memory', () => {
    const now = new Date()
    const lead = makeLead('5-889', { name: 'Storage Customer' })
    let ws = { ...createEmptyWorkspace(now), leads: [lead] }
    ws = addReferrer(ws, 'Storage Referrer', '', now)
    ws = saveReferral(ws, { referrerId: ws.referrers[0].id, customerName: lead.name, customerContact: '', accountNumber: lead.accountNumber }, now)
    ws = recordSale(ws, lead, 'Deal', now, 20_000)
    const id = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', now), id, 'activated', now, 'ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    openReferrals()
    const failedSave = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    try {
      fireEvent.click(referralRow('Storage Customer').getByRole('button', { name: /MARK PAID/ }))
      fireEvent.click(dialog().getByRole('button', { name: 'MARK AS PAID' }))
      expect(screen.getByText(/Payment marked paid in this session only/)).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('Browser storage is full or unavailable')
      expect(referralRow('Storage Customer').getByText('Paid', { selector: '.status-pill' })).toBeInTheDocument()
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).referrals[0].payments).toEqual([])
    } finally { failedSave.mockRestore() }
  })

  it('refuses a stale payment confirmation after another tab changes the price', () => {
    const now = new Date()
    const lead = makeLead('5-888', { name: 'Changed Customer' })
    let ws = { ...createEmptyWorkspace(now), leads: [lead] }
    ws.settings.autoCopy = false
    ws = addReferrer(ws, 'Referrer', '', now)
    ws = saveReferral(ws, { referrerId: ws.referrers[0].id, customerName: lead.name, customerContact: '', accountNumber: lead.accountNumber }, now)
    ws = recordSale(ws, lead, 'Deal', now, 20_000)
    const saleId = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, saleId, 'pending_confirmation', now), saleId, 'activated', now, 'ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    openReferrals()
    fireEvent.click(referralRow('Changed Customer').getByRole('button', { name: /MARK PAID/ }))
    const changed = editSale(ws, saleId, 'Deal', 'ATT', new Date(now.getTime() + 1000), 20_001)
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(changed) }))
    fireEvent.click(dialog().getByRole('button', { name: 'MARK AS PAID' }))
    expect(screen.getByText(/Payment not recorded/)).toBeInTheDocument()
    expect(referralRow('Changed Customer').getByText('R30.00')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).referrals[0].payments).toEqual([])
  })
})

describe('referrer management', () => {
  const seeded = (now = new Date()) => {
    let ws = createEmptyWorkspace(now)
    ws.settings.autoCopy = false
    ws = addReferrer(ws, 'Nandi Molefe', '082 000 0101', now, 'Prefers a WhatsApp before a call.')
    ws = addReferrer(ws, 'Simon Jacobs', '', now)
    ws = saveReferral(ws, { referrerId: ws.referrers[0].id, customerName: 'Linked Customer', customerContact: '', accountNumber: null }, now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    return ws
  }
  // Referral rows and referrer cards both use h3, so scope by the card class rather than the level.
  const referrerCardNamed = (name: string) => {
    const heading = [...document.querySelectorAll<HTMLElement>('h3.referrer-name')].find(item => item.textContent === name)
    if (!heading) throw new Error(`No referrer card for ${name}`)
    return within(heading.closest('article')!)
  }
  const referrerNames = () => [...document.querySelectorAll<HTMLElement>('h3.referrer-name')].map(item => item.textContent)

  it('adds a referrer on their own, with a note, and shows duplicate warnings', () => {
    cleanWorkspace()
    render(<App />)
    openReferrals()
    fireEvent.click(screen.getByRole('button', { name: 'ADD REFERRER' }))
    expect(dialog().getByRole('heading', { name: 'Add a referrer.' })).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'ADD REFERRER' })).toBeDisabled()
    fireEvent.change(dialog().getByLabelText(/^NAME/), { target: { value: 'Thando Nkosi' } })
    fireEvent.change(dialog().getByLabelText(/^CONTACT/), { target: { value: '083 555 0101' } })
    fireEvent.change(dialog().getByLabelText(/PRIVATE NOTE/), { target: { value: 'Runs the salon on 4th Avenue.' } })
    fireEvent.click(dialog().getByRole('button', { name: 'ADD REFERRER' }))
    const card = referrerCardNamed('Thando Nkosi')
    expect(card.queryByText('083 555 0101')).toBeInTheDocument()
    expect(card.queryByText('Runs the salon on 4th Avenue.')).toBeInTheDocument()
    expect(card.queryByText('No referrals yet')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'ADD REFERRER' }))
    fireEvent.change(dialog().getByLabelText(/^NAME/), { target: { value: '  thando   nkosi ' } })
    expect(dialog().getByText(/may be Thando Nkosi, already on your list/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'ADD REFERRER' }))
    // A warning is not a block, because two people can genuinely share a name.
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!).referrers as { name: string }[]
    expect(stored.map(person => person.name.toLowerCase().replace(/\s+/g, ' '))).toEqual(['thando nkosi', 'thando nkosi'])
  })

  it('edits a referrer everywhere they appear and keeps the recorded payment name', () => {
    const now = new Date()
    const ws = seeded(now)
    const updated = { ...ws, referrers: ws.referrers.map(referrer => referrer.id === ws.referrers[0].id
      ? { ...referrer, name: 'Nandi M. Molefe', notes: 'Renamed after her wedding.', updatedAt: new Date(now.getTime() + 1000).toISOString() }
      : referrer) }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
    render(<App />)
    openReferrals()
    expect(referralRow('Linked Customer').getByText('Nandi M. Molefe')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit referrer Nandi M. Molefe' }))
    expect(dialog().getByLabelText(/^NAME/)).toHaveValue('Nandi M. Molefe')
    expect(dialog().getByLabelText(/PRIVATE NOTE/)).toHaveValue('Renamed after her wedding.')
    fireEvent.change(dialog().getByLabelText(/^CONTACT/), { target: { value: '082 999 0000' } })
    fireEvent.click(dialog().getByRole('button', { name: 'SAVE CHANGES' }))
    expect(referrerCardNamed('Nandi M. Molefe').queryByText('082 999 0000')).toBeInTheDocument()
    expect(referralRow('Linked Customer').getByText('082 999 0000')).toBeInTheDocument()

    // Another tab changed the record first: the stale dialog refuses to overwrite it.
    fireEvent.click(screen.getByRole('button', { name: 'Edit referrer Nandi M. Molefe' }))
    const changed = { ...updated, referrers: updated.referrers.map(referrer => referrer.id === updated.referrers[0].id
      ? { ...referrer, updatedAt: new Date(now.getTime() + 5000).toISOString() } : referrer) }
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(changed) }))
    fireEvent.change(dialog().getByLabelText(/^NAME/), { target: { value: 'Stale Name' } })
    fireEvent.click(dialog().getByRole('button', { name: 'SAVE CHANGES' }))
    expect(screen.getByText(/Referrer changed in another tab/)).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).referrers[0].name).toBe('Nandi M. Molefe')
  })

  it('archives and restores a referrer without losing referrals, and keeps them out of new ones', () => {
    const now = new Date()
    let ws = createEmptyWorkspace(now)
    ws.settings.autoCopy = false
    ws = addReferrer(ws, 'Nandi Molefe', '082 000 0101', now, 'Met at the taxi rank.')
    ws = addReferrer(ws, 'Simon Jacobs', '', now)
    ws = saveReferral(ws, { referrerId: ws.referrers[1].id, customerName: 'Simon Customer', customerContact: '', accountNumber: null }, now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    openReferrals()

    // A person with referrals can still be archived, unlike deletion.
    fireEvent.click(screen.getByRole('button', { name: 'Archive referrer Simon Jacobs' }))
    expect(dialog().getByText(/existing referrals, totals and payment history are kept/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'ARCHIVE REFERRER' }))
    // The referral itself is untouched and still shows the attribution.
    expect(referralRow('Simon Customer').getByText('Simon Jacobs')).toBeInTheDocument()

    // Archived people leave the active list but remain available under their own filter.
    expect(referrerNames()).toEqual(['Nandi Molefe'])
    fireEvent.change(screen.getByLabelText('Filter referrers'), { target: { value: 'archived' } })
    expect(referrerNames()).toEqual(['Simon Jacobs'])
    expect(referrerCardNamed('Simon Jacobs').queryByText('ARCHIVED')).toBeInTheDocument()

    // A new introduction cannot choose them.
    fireEvent.click(screen.getAllByRole('button', { name: 'ADD REFERRAL' })[0])
    const options = within(dialog().getByLabelText(/WHO REFERRED THEM/)).getAllByRole('option') as HTMLOptionElement[]
    expect(options.map(option => option.textContent)).not.toContain('Simon Jacobs')
    fireEvent.click(dialog().getByRole('button', { name: 'CANCEL' }))

    fireEvent.click(screen.getByRole('button', { name: 'Restore referrer Simon Jacobs' }))
    expect(screen.getByText(/is active again/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Filter referrers'), { target: { value: 'active' } })
    expect(referrerNames()).toEqual(expect.arrayContaining(['Simon Jacobs', 'Nandi Molefe']))
    expect(referrerCardNamed('Simon Jacobs').queryByText('ARCHIVED')).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).referrers.find((person: { name: string }) => person.name === 'Simon Jacobs').archivedAt).toBeNull()
  })

  it('scopes the tracker to one referrer and searches notes', () => {
    const now = new Date()
    let ws = seeded(now)
    ws = saveReferral(ws, { referrerId: ws.referrers[1].id, customerName: 'Second Customer', customerContact: '', accountNumber: null }, now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    openReferrals()
    expect(screen.getAllByRole('article', { name: /^Referral for/ })).toHaveLength(2)
    fireEvent.click(referrerCardNamed('Nandi Molefe').getByRole('button', { name: /VIEW REFERRALS/ }))
    expect(screen.getAllByRole('article', { name: /^Referral for/ })).toHaveLength(1)
    expect(screen.queryByRole('article', { name: 'Referral for Second Customer' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Clear referrer filter/ }))
    expect(screen.getAllByRole('article', { name: /^Referral for/ })).toHaveLength(2)

    // The private note is searchable, so a note-only hint still finds the person.
    fireEvent.change(screen.getByLabelText('Search referrers'), { target: { value: 'WhatsApp' } })
    expect(referrerNames()).toEqual(['Nandi Molefe'])
    fireEvent.change(screen.getByLabelText('Search referrers'), { target: { value: 'nobody' } })
    expect(screen.getByText(/No referrers match that search/)).toBeInTheDocument()
  })

  it('shows the note and the archived sample referrer on the demo workspace', () => {
    render(<App />)
    openReferrals()
    expect(referrerCardNamed('Nandi Molefe').queryByText('Prefers a WhatsApp message before a call. Works with Thandi.')).toBeInTheDocument()
    // The sample workspace includes one archived person, so the filter must reveal them.
    fireEvent.change(screen.getByLabelText('Filter referrers'), { target: { value: 'archived' } })
    expect(referrerNames()).toEqual(['Anele Mokoena'])
    expect(referrerCardNamed('Anele Mokoena').queryByText('ARCHIVED')).toBeInTheDocument()
  })
})

describe('payouts and statements', () => {
  /** Two referrers: one reward still owed, one already paid. */
  function owedAndPaid() {
    const now = new Date()
    const first = makeLead('5-771', { name: 'Owed Customer' })
    const second = makeLead('5-772', { name: 'Settled Customer' })
    let ws: ReturnType<typeof createEmptyWorkspace> = { ...createEmptyWorkspace(now), leads: [first, second] }
    ws = addReferrer(ws, 'Nandi Example', '082 000 0701', now)
    ws = addReferrer(ws, 'Simon Example', '083 000 0702', now)
    ws = saveReferral(ws, { referrerId: ws.referrers[0].id, customerName: first.name, customerContact: '', accountNumber: first.accountNumber }, now)
    ws = saveReferral(ws, { referrerId: ws.referrers[1].id, customerName: second.name, customerContact: '', accountNumber: second.accountNumber }, now)
    ws = recordSale(ws, first, 'Everyday plan', now, 20_000)
    ws = recordSale(ws, second, 'Home plan', now, 30_000)
    for (const packageName of ['Everyday plan', 'Home plan']) {
      const id = ws.sales.find(sale => sale.packageName === packageName)!.id
      ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', now), id, 'activated', now, 'ATT')
    }
    ws = markReferralPaid(ws, ws.referrals.find(referral => referral.accountNumber === second.accountNumber)!.id, now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    return ws
  }

  it('lists what is owed by person and copies a pasteable payout sheet', async () => {
    owedAndPaid()
    render(<App />)
    openReferrals()

    const payouts = within(screen.getByRole('region', { name: /Payouts/ }))
    expect(payouts.getByRole('article', { name: 'Payout to Nandi Example' })).toHaveTextContent('R20.00')
    expect(payouts.getByText('Owed Customer')).toBeInTheDocument()
    expect(payouts.getByText(/TOTAL DUE/).parentElement).toHaveTextContent('R20.00')
    // A paid reward is not owed, so that person has no payout card and no second amount anywhere.
    expect(payouts.queryByRole('article', { name: 'Payout to Simon Example' })).not.toBeInTheDocument()
    expect(screen.getByText('R30.00', { selector: '.referral-amount strong' })).toBeInTheDocument()

    fireEvent.click(payouts.getByRole('button', { name: 'COPY SHEET' }))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1))
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0]
    expect(copied).toContain('Nandi Example · 082 000 0701 — R20.00')
    expect(copied).toContain('R20.00 · Owed Customer · 5-771 · Everyday plan')
    expect(copied).toContain('TOTAL DUE R20.00')
    expect(copied).not.toContain('Settled Customer')
    expect(screen.getByRole('status')).toHaveTextContent('Payout sheet copied')
  })

  it('opens one person’s statement with their customers, money and payment history', async () => {
    owedAndPaid()
    const objectUrl = vi.fn(() => 'blob:statement')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: objectUrl })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    // Stop jsdom from attempting to follow the blob URL; the file contents are covered by the domain tests.
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<App />)
    openReferrals()

    fireEvent.click(screen.getByRole('button', { name: 'Open statement for Simon Example' }))
    let statement = dialog()
    expect(statement.getByRole('heading', { name: 'Referrer statement.' })).toBeInTheDocument()
    expect(statement.getByText('083 000 0702')).toBeInTheDocument()
    expect(statement.getByText('READY TO PAY').parentElement).toHaveTextContent('R0.00')
    expect(statement.getByText('PAID TO DATE').parentElement).toHaveTextContent('R30.00')
    // Listed once as a referred customer and once in the payment history.
    expect(statement.getAllByText('Settled Customer')).toHaveLength(2)
    expect(statement.getByText('Home plan', { exact: false })).toBeInTheDocument()
    expect(statement.getByText(/marked paid manually/)).toBeInTheDocument()

    fireEvent.click(statement.getByRole('button', { name: 'COPY STATEMENT' }))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled())
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0]
    expect(copied).toContain('REFERRER STATEMENT · Simon Example')
    expect(copied).toContain('1 referral · R0.00 ready to pay · R30.00 paid to date')
    expect(copied).toContain('Settled Customer')

    fireEvent.click(statement.getByRole('button', { name: 'EXPORT CSV' }))
    await waitFor(() => expect(objectUrl).toHaveBeenCalled())
    const anchor = click.mock.instances[0] as HTMLAnchorElement
    expect(anchor.download).toMatch(/^ultralead-referrer-simon-example-\d{4}-\d{2}-\d{2}\.csv$/)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('downloaded.'))

    fireEvent.click(statement.getByRole('button', { name: /DONE/ }))
    // The other person still has money waiting, so their statement shows it as owed.
    const people = within(screen.getByRole('region', { name: /Referrers/ }))
    fireEvent.click(people.getByRole('button', { name: 'Open statement for Nandi Example' }))
    statement = dialog()
    expect(statement.getByText('READY TO PAY').parentElement).toHaveTextContent('R20.00')
    expect(statement.getByText('PAID TO DATE').parentElement).toHaveTextContent('R0.00')
    expect(statement.getByText('Owed Customer')).toBeInTheDocument()
    expect(statement.getByText(/No payments recorded/)).toBeInTheDocument()
  })
})
