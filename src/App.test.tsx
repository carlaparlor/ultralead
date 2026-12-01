import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import { localDayKey } from './domain/dates'
import { STORAGE_KEY } from './domain/storage'
import { makeLead } from './domain/testFixtures'
import { recordNoAnswer, recordNotInterested, recordSale, saveCallback, saveNotes, updateSaleStage } from './domain/workspace'
import { createEmptyWorkspace } from './domain/workspace'

const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) }
const openImport = () => fireEvent.click(screen.getByRole('button', { name: 'IMPORT LEADS' }))
const dialog = () => within(screen.getByRole('dialog'))
const importRows = (rows: string) => {
  openImport()
  fireEvent.change(dialog().getByLabelText(/PASTE YOUR LEAD LIST/), { target: { value: rows } })
  fireEvent.click(dialog().getByRole('button', { name: 'IMPORT LEADS' }))
}

beforeEach(() => {
  localStorage.clear()
  clipboard.writeText.mockClear()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
})

describe('calling workflow', () => {
  it('imports, filters, reviews age, schedules a callback and completes a sale', async () => {
    render(<App />)
    expect(screen.getByText('SAMPLE DATA')).toBeInTheDocument()
    openImport()
    fireEvent.change(dialog().getByLabelText(/PASTE YOUR LEAD LIST/), { target: { value: [
      'Active Person\tActive\tConsumer\t5-100\t9001010000000\t2026-09-01',
      'Older Person\tProspect\tConsumer\t5-101\t6001010000000\t2026-09-01',
      'Valid Person\tProspect\tConsumer\t5-102\t9908169875084\t2026-09-01',
      'Review Person\tProspect\tConsumer\t5-103\t2026-09-01',
    ].join('\n') } })
    expect(dialog().getByText(/Filtered from calling/)).toBeInTheDocument()
    expect(dialog().getByText(/held for age review/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'IMPORT LEADS' }))
    expect(screen.queryByText('SAMPLE DATA')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Valid Person' })).toBeInTheDocument()
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith('5-102'))

    fireEvent.change(screen.getByLabelText('CUSTOMER NOTES'), { target: { value: 'Prefers afternoons' } })
    fireEvent.click(screen.getByRole('button', { name: /Callback C/ }))
    fireEvent.change(dialog().getByLabelText(/CALLBACK NOTE/), { target: { value: 'Call after work' } })
    fireEvent.click(dialog().getByRole('button', { name: /SAVE CALLBACK/ }))
    expect(screen.getByRole('heading', { name: 'Queue is clear.' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /All leads/ }))
    expect(screen.getByText('Age review needed', { selector: '.status-pill' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /VERIFY AGE/ }))
    fireEvent.click(dialog().getByRole('button', { name: /YES, UNDER 60/ }))
    fireEvent.click(screen.getByRole('button', { name: /^CALL$/ }))
    expect(screen.getByRole('heading', { name: 'Review Person' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Made a sale/ }))
    fireEvent.change(dialog().getByLabelText(/PACKAGE/), { target: { value: 'A changing deal' } })
    // No ATT/non-ATT choice before vetting.
    expect(dialog().queryByLabelText(/NON-ATT/)).not.toBeInTheDocument()
    expect(dialog().getByText(/ATT or non-ATT\?/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /START CREDIT VETTING/ }))
    fireEvent.click(screen.getByRole('button', { name: /Sales pipeline/ }))
    expect(screen.getByText('A changing deal')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /VETTING APPROVED/ }))
    fireEvent.click(screen.getByRole('button', { name: /COMPLETE ACTIVATION/ }))
    // The type is asked for exactly here.
    expect(dialog().getByRole('radio', { name: /^ATT/ })).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: /COMPLETE ACTIVATION/ })).toBeDisabled()
    fireEvent.click(dialog().getByLabelText(/NON-ATT/))
    fireEvent.click(dialog().getByRole('button', { name: /COMPLETE ACTIVATION/ }))
    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    // New activations land in this month's group; older months stay closed until opened.
    expect(screen.getByText('A changing deal')).toBeInTheDocument()
    expect(screen.getByText('NON-ATT', { selector: '.status-pill' })).toBeInTheDocument()

    importRows('Next Person\tProspect\tConsumer\t5-104\t9501010000000\t2026-10-28')
    fireEvent.click(screen.getByRole('button', { name: /Callbacks/ }))
    expect(screen.getByText('Valid Person')).toBeInTheDocument()
    expect(screen.getByText('Call after work')).toBeInTheDocument()
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.profiles['5-102'].notes).toBe('Prefers afternoons')
    expect(saved.sales.filter((sale: { stage: string }) => sale.stage === 'activated')).toHaveLength(1)
  })

  it('imports a pasted lead list from anywhere on the desk and can undo it', async () => {
    render(<App />)
    const paste = new Event('paste', { bubbles: true }) as Event & { clipboardData: unknown }
    paste.clipboardData = { getData: () => 'Paste Person\tProspect\tConsumer\t5-880\t9001010000000' }
    fireEvent(window, paste)
    expect(screen.getByRole('heading', { name: 'Paste Person' })).toBeInTheDocument()
    expect(screen.queryByText('SAMPLE DATA')).not.toBeInTheDocument()
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith('5-880'))
    fireEvent.click(screen.getByRole('button', { name: 'UNDO' }))
    expect(screen.getByText('SAMPLE DATA')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Paste Person' })).not.toBeInTheDocument()
  })

  it('keeps the chosen import mode for the next paste', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'ADD' }))
    expect(screen.getByRole('button', { name: 'ADD' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'REPLACE' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('uses n, x, c and the arrow keys on the calling desk', async () => {
    render(<App />)
    importRows('Cycle One Prospect Consumer 5-921 9001010000000\nCycle Two Prospect Consumer 5-922 9001010000000')
    const shown = () => screen.getByText(/^5-92[12]$/, { selector: '.account-box strong' }).textContent
    const first = shown()
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    const second = shown()
    expect(second).not.toBe(first)
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(shown()).toBe(first)
    // c opens the callback dialog
    fireEvent.keyDown(window, { key: 'c' })
    expect(dialog().getByLabelText(/CALLBACK NOTE/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /CANCEL/ }))
    // n logs a no answer for the current lead; x marks not interested
    fireEvent.keyDown(window, { key: 'n' })
    fireEvent.keyDown(window, { key: 'x' })
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    const outcomes = Object.values(saved.profiles as Record<string, { attempts: { outcome: string }[]; doNotCall: boolean }>)
      .flatMap(profile => profile.attempts.map(attempt => attempt.outcome))
    expect(outcomes).toEqual(expect.arrayContaining(['no_answer', 'not_interested']))
  })

  it('keeps notes and call history reachable after a sale, in every stage', () => {
    const now = new Date()
    const a = makeLead('5-871', { name: 'Sold Person' }), b = makeLead('5-872', { name: 'Activated Person' })
    let ws = { ...createEmptyWorkspace(now), leads: [a, b] }
    ws = saveNotes(ws, a.accountNumber, 'Wants the family package')
    ws = recordSale(ws, a, 'Family 50GB', now)
    ws = saveNotes(ws, b.accountNumber, 'Happy on the call')
    ws = recordSale(ws, b, 'Solo 20GB', now)
    const id = ws.sales.find(sale => sale.packageName === 'Solo 20GB')!.id
    ws = updateSaleStage(ws, id, 'pending_confirmation', now)
    ws = updateSaleStage(ws, id, 'activated', now, 'ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)

    // In credit vetting
    fireEvent.click(screen.getByRole('button', { name: /Sales pipeline/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Notes and history for Sold Person' }))
    expect(dialog().getByLabelText(/CUSTOMER NOTES/)).toHaveValue('Wants the family package')
    expect(dialog().getByText('Credit vetting')).toBeInTheDocument()
    fireEvent.change(dialog().getByLabelText(/CUSTOMER NOTES/), { target: { value: 'Prefers Friday delivery' } })
    fireEvent.click(dialog().getByRole('button', { name: /DONE/ }))
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).profiles['5-871'].notes).toBe('Prefers Friday delivery')

    // Activated — from the activations list, including the recorded type and call history
    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Notes and history for Activated Person' }))
    expect(dialog().getByLabelText(/CUSTOMER NOTES/)).toHaveValue('Happy on the call')
    expect(dialog().getByText('Activated · ATT')).toBeInTheDocument()
    expect(dialog().getByText('Sale recorded', { selector: '.history-outcome' })).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /DONE/ }))

    // Still reachable from All leads
    fireEvent.click(screen.getByRole('button', { name: /All leads/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Notes and history for Sold Person' }))
    expect(dialog().getByLabelText(/CUSTOMER NOTES/)).toHaveValue('Prefers Friday delivery')
  })

  it('reports monthly performance for the month in progress and the months before it', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const now = new Date(2026, 9, 28, 10)
      vi.setSystemTime(now)
      const a = makeLead('5-881', { name: 'Insight Person' }), b = makeLead('5-882', { name: 'Older Person' })
      let ws = { ...createEmptyWorkspace(now), leads: [a, b] }
      ws = recordNotInterested(ws, a, now)
      ws = recordNoAnswer(ws, b, new Date(now.getTime() - 2 * 60 * 60 * 1000))
      ws = recordSale(ws, b, 'Insight Deal', now, 20_000)
      const saleId = ws.sales[0].id
      ws = updateSaleStage(ws, saleId, 'pending_confirmation', now)
      ws = updateSaleStage(ws, saleId, 'activated', now, 'ATT')
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
      render(<App />)
      fireEvent.click(screen.getByRole('button', { name: /Insights/ }))
      expect(screen.getByRole('heading', { name: 'Insights' })).toBeInTheDocument()
      // The month in progress, not a rolling window.
      const figures = within(screen.getByRole('group', { name: 'Month to date' }))
      expect(figures.getByText('ACTIVATED').parentElement).toHaveTextContent('1')
      expect(figures.getByText('CALLS LOGGED').parentElement).toHaveTextContent('3')
      expect(figures.getByText('SALES RECORDED').parentElement).toHaveTextContent('1')
      // Every activation is reachable from the month it belongs to.
      fireEvent.click(screen.getByRole('button', { name: /October 2026: 1\. Open activations/ }))
      expect(screen.getByRole('dialog')).toHaveTextContent('Older Person')
      expect(screen.getByRole('dialog')).toHaveTextContent('Insight Deal')
    } finally { vi.useRealTimers() }
  })

  it('shows no activation type for sales still in vetting or confirmation', () => {
    const now = new Date()
    const a = makeLead('5-861', { name: 'Vetting Person' }), b = makeLead('5-862', { name: 'Confirming Person' })
    let ws = { ...createEmptyWorkspace(now), leads: [a, b] }
    ws = recordSale(ws, a, 'Vetting Deal', now)
    ws = recordSale(ws, b, 'Confirm Deal', now)
    const id = ws.sales.find(sale => sale.packageName === 'Confirm Deal')!.id
    ws = updateSaleStage(ws, id, 'pending_confirmation', now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Sales pipeline/ }))
    expect(screen.getAllByText('AT ACTIVATION')).toHaveLength(2)
    expect(screen.queryByText('ATT', { selector: '.sale-details strong' })).not.toBeInTheDocument()
  })

  it('cycles with the arrows and does not fire shortcuts while typing', async () => {
    render(<App />)
    importRows('Person One Prospect Consumer 5-201 9001010000000\nPerson Two Prospect Consumer 5-202 9001010000000')
    const initial = screen.getByText(/^5-20[12]$/, { selector: '.account-box strong' }).textContent
    clipboard.writeText.mockClear()
    fireEvent.keyDown(screen.getByLabelText('CUSTOMER NOTES'), { key: 'n' })
    expect(screen.getByText(/^5-20[12]$/, { selector: '.account-box strong' })).toHaveTextContent(initial!)
    fireEvent.click(screen.getByRole('button', { name: /SKIP LEAD/ }))
    const next = screen.getByText(/^5-20[12]$/, { selector: '.account-box strong' }).textContent
    expect(next).not.toBe(initial)
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith(next))
    fireEvent.keyDown(window, { key: 'x' })
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.profiles[next!].doNotCall).toBe(true)
  })

  it('clears only the selected category after confirmation', () => {
    const now = new Date()
    const a = makeLead('5-301'), b = makeLead('5-302')
    let ws = { ...createEmptyWorkspace(now), leads: [a, b] }
    ws = saveNotes(ws, a.accountNumber, 'Keep my note')
    ws = saveCallback(ws, a, new Date(now.getTime() + 3600000).toISOString(), 'Keep until cleared', now)
    ws = recordSale(ws, b, 'Some package', now)
    const id = ws.sales[0].id
    ws = updateSaleStage(ws, id, 'pending_confirmation', now)
    ws = updateSaleStage(ws, id, 'activated', now, 'ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Data & settings/ }))
    const row = screen.getByText('Callbacks', { selector: '.settings-row strong' }).closest('.settings-row')!
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'CLEAR' }))
    expect(dialog().getByText(/removes scheduled callbacks only/i)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /CLEAR THIS CATEGORY/ }))
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.callbacks).toHaveLength(0)
    expect(saved.leads).toHaveLength(2)
    expect(saved.sales).toHaveLength(1)
    expect(saved.profiles['5-301'].notes).toBe('Keep my note')
  })

  it('can return a lead to the queue after its sale record is deleted without erasing history', () => {
    const now = new Date()
    const lead = makeLead('5-499', { name: 'Deleted Sale Person' })
    let ws = recordSale({ ...createEmptyWorkspace(now), leads: [lead] }, lead, 'Deal', now)
    ws = { ...ws, sales: [] }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /All leads/ }))
    fireEvent.click(screen.getByRole('button', { name: /RETURN TO QUEUE/ }))
    expect(dialog().getByText(/previously had a sale recorded/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /RETURN TO QUEUE/ }))
    expect(screen.getByRole('button', { name: 'CALL' })).toBeInTheDocument()
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.profiles['5-499'].attempts).toHaveLength(1)
  })

  it('deletes one callback and one activation without deleting the daily leads or notes', () => {
    const now = new Date()
    const a = makeLead('5-451', { name: 'Callback Person' }), b = makeLead('5-452', { name: 'Sale Person' })
    let ws = { ...createEmptyWorkspace(now), leads: [a, b] }
    ws = saveNotes(ws, a.accountNumber, 'Keep note')
    ws = saveCallback(ws, a, new Date(now.getTime() + 3600000).toISOString(), '', now)
    ws = recordSale(ws, b, 'Deal', now)
    const id = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', now), id, 'activated', now, 'ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Callbacks/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete callback for Callback Person' }))
    fireEvent.click(dialog().getByRole('button', { name: /DELETE CALLBACK/ }))
    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete activation for Sale Person' }))
    fireEvent.click(dialog().getByRole('button', { name: /DELETE RECORD/ }))
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.callbacks).toHaveLength(0)
    expect(saved.sales).toHaveLength(0)
    expect(saved.leads).toHaveLength(2)
    expect(saved.profiles['5-451'].notes).toBe('Keep note')
  })

  it('paginates large lead lists and resets the page when searching', () => {
    const now = new Date()
    const leads = Array.from({ length: 75 }, (_, index) => makeLead(`5-${500 + index}`, { name: `Customer ${index + 1}` }))
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...createEmptyWorkspace(now), leads }))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /All leads/ }))
    expect(screen.getAllByRole('row')).toHaveLength(51) // header plus 50 leads
    fireEvent.click(screen.getByRole('button', { name: 'Next leads page' }))
    expect(screen.getAllByRole('row')).toHaveLength(26)
    expect(screen.getByText('Customer 75')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search leads'), { target: { value: 'Customer 1' } })
    expect(screen.getByText('Customer 1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next leads page' })).not.toBeInTheDocument()
  })

  it('copies and displays a callback that becomes due just before advancing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const start = new Date(2026, 9, 28, 10)
      vi.setSystemTime(start)
      const fresh = makeLead('5-601', { name: 'Fresh Person' })
      const callbackLead = makeLead('5-602', { name: 'Due Person' })
      let ws = { ...createEmptyWorkspace(start), leads: [fresh, callbackLead] }
      ws = saveCallback(ws, callbackLead, new Date(start.getTime() + 10000).toISOString(), '', start)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
      render(<App />)
      expect(screen.getByRole('heading', { name: 'Fresh Person' })).toBeInTheDocument()
      vi.setSystemTime(new Date(start.getTime() + 20000))
      clipboard.writeText.mockClear()
      fireEvent.click(screen.getByRole('button', { name: /No answer/ }))
      expect(screen.getByRole('heading', { name: 'Due Person' })).toBeInTheDocument()
      expect(clipboard.writeText).toHaveBeenCalledWith('5-602')
    } finally { vi.useRealTimers() }
  })

  it('groups activations by the month they activated in', () => {
    const now = new Date()
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 12, 10)
    const a = makeLead('5-801', { name: 'Today Person' }), b = makeLead('5-802', { name: 'Old Person' })
    let ws = { ...createEmptyWorkspace(now), leads: [a, b] }
    ws = recordSale(ws, a, 'Current', now)
    let id = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', now), id, 'activated', now, 'ATT')
    ws = recordSale(ws, b, 'Previous', lastMonth)
    id = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', lastMonth), id, 'activated', lastMonth, 'Non-ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    // This month opens with its own group; last month is a separate, collapsed group.
    const thisMonthGroup = screen.getByRole('region', { name: `${new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric' }).format(now)} activations` })
    expect(within(thisMonthGroup).getByText('Today Person')).toBeInTheDocument()
    expect(within(thisMonthGroup).queryByText('Old Person')).not.toBeInTheDocument()
    // The month is the default view, so only this month's group is shown.
    expect(screen.getAllByRole('button', { name: /activated$/ })).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Activation period'), { target: { value: 'last' } })
    expect(screen.getByText('Old Person')).toBeInTheDocument()
    expect(screen.queryByText('Today Person')).not.toBeInTheDocument()
    expect(screen.getByText('SHOWING 1 OF 1 ACTIVATIONS')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Activation period'), { target: { value: 'all' } })
    // All time keeps one group per month; older months start closed but can be opened.
    const toggles = screen.getAllByRole('button', { name: /activated$/ })
    expect(toggles).toHaveLength(2)
    expect(toggles[0]).toHaveAttribute('aria-expanded', 'true')
    const older = toggles[1]
    expect(older).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(older)
    expect(older).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Old Person')).toBeInTheDocument()
  })

  it('sets a monthly activation target and measures the month against it', () => {
    const now = new Date()
    const a = makeLead('5-901', { name: 'Target Person' })
    let ws = { ...createEmptyWorkspace(now), leads: [a] }
    ws = recordSale(ws, a, 'Target Deal', now, 20_000)
    const id = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', now), id, 'activated', now, 'ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Data & settings/ }))
    fireEvent.change(screen.getByLabelText('Activations per month'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: 'SAVE' }))
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).settings.monthlyActivationTarget).toBe(4)
    fireEvent.click(screen.getByRole('button', { name: /Insights/ }))
    expect(screen.getByText('1 of 4')).toBeInTheDocument()
    expect(screen.getByText('3 TO GO')).toBeInTheDocument()
    // A target is a benchmark, not a change to what is counted.
    fireEvent.click(screen.getByRole('button', { name: /Data & settings/ }))
    fireEvent.change(screen.getByLabelText('Activations per month'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'SAVE' }))
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).settings.monthlyActivationTarget).toBeNull()
  })

  it('opens the activation log on the month chosen from the chart', () => {
    const now = new Date()
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 12, 10)
    const a = makeLead('5-911', { name: 'This Month Person' }), b = makeLead('5-912', { name: 'Last Month Person' })
    let ws = { ...createEmptyWorkspace(now), leads: [a, b] }
    ws = recordSale(ws, a, 'Current', now)
    let id = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', now), id, 'activated', now, 'ATT')
    ws = recordSale(ws, b, 'Previous', lastMonth)
    id = ws.sales[0].id
    ws = updateSaleStage(updateSaleStage(ws, id, 'pending_confirmation', lastMonth), id, 'activated', lastMonth, 'Non-ATT')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Insights/ }))
    const label = new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric' }).format(lastMonth)
    fireEvent.click(screen.getByRole('button', { name: `${label}: 1. Open activations.` }))
    const sheet = within(screen.getByRole('dialog'))
    // The dialog opens straight on that month, so no extra filtering is needed.
    expect(sheet.getByText('Last Month Person')).toBeInTheDocument()
    expect(sheet.queryByText('This Month Person')).not.toBeInTheDocument()
    const thisLabel = new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric' }).format(now)
    fireEvent.click(sheet.getByRole('button', { name: `${thisLabel}: 1 activation` }))
    expect(sheet.getByText('This Month Person')).toBeInTheDocument()
    expect(sheet.queryByText('Last Month Person')).not.toBeInTheDocument()
  })

  it('accepts a valid workspace update from another tab on the same origin', () => {
    render(<App />)
    const now = new Date()
    const incoming = { ...createEmptyWorkspace(now), leads: [makeLead('5-700', { name: 'Another Tab' })] }
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(incoming) }))
    expect(screen.getByRole('heading', { name: 'Another Tab' })).toBeInTheDocument()
    expect(screen.queryByText('SAMPLE DATA')).not.toBeInTheDocument()
  })

  it('does not keep a manually selected customer on screen if another tab suppresses them', () => {
    const now = new Date()
    const a = makeLead('5-901', { name: 'Suppressed Person' }), b = makeLead('5-902', { name: 'Other Person' })
    const ws = { ...createEmptyWorkspace(now), leads: [a, b] }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /All leads/ }))
    const row = screen.getByText('Suppressed Person').closest('tr')!
    fireEvent.click(within(row).getByRole('button', { name: 'CALL' }))
    expect(screen.getByRole('heading', { name: 'Suppressed Person' })).toBeInTheDocument()
    const incoming = recordNotInterested(ws, a, now)
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(incoming) }))
    expect(screen.queryByRole('heading', { name: 'Suppressed Person' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Other Person' })).toBeInTheDocument()
  })

  it('validates and confirms backups before replacing the workspace', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Data & settings/ }))
    const input = screen.getByLabelText('Choose backup file')
    const bad = new File(['invalid'], 'bad.json', { type: 'application/json' })
    Object.defineProperty(bad, 'text', { value: async () => 'invalid' })
    fireEvent.change(input, { target: { files: [bad] } })
    expect(await screen.findByText(/not a valid ultralead\+ backup/)).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).isDemo).toBe(true)

    const now = new Date()
    const backup = { ...createEmptyWorkspace(now), leads: [makeLead('5-999', { name: 'Restored Person' })] }
    const good = new File([JSON.stringify(backup)], 'good.json', { type: 'application/json' })
    Object.defineProperty(good, 'text', { value: async () => JSON.stringify(backup) })
    fireEvent.change(input, { target: { files: [good] } })
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: /RESTORE BACKUP/ }))
    expect(screen.getByRole('heading', { name: 'Restored Person' })).toBeInTheDocument()
  })

  it('does not clear real data if another tab replaces the demo while confirmation is open', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /CLEAR SAMPLE DATA/ }))
    const now = new Date()
    const incoming = { ...createEmptyWorkspace(now), leads: [makeLead('5-998', { name: 'Real Person' })] }
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(incoming) }))
    fireEvent.click(dialog().getByRole('button', { name: /CLEAR SAMPLE DATA/ }))
    expect(screen.getByRole('heading', { name: 'Real Person' })).toBeInTheDocument()
    expect(screen.getByText(/nothing was cleared/)).toBeInTheDocument()
  })

  it('loads the sample workspace back after it was cleared', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /CLEAR SAMPLE DATA/ }))
    fireEvent.click(dialog().getByRole('button', { name: /CLEAR SAMPLE DATA/ }))
    expect(screen.queryByText(/SAMPLE DATA/)).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).isDemo).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: /Data & settings/ }))
    fireEvent.click(screen.getByRole('button', { name: 'LOAD SAMPLE DATA' }))
    expect(dialog().getByText(/is replaced by the sample data/)).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'LOAD SAMPLE DATA' }))
    // The sample is clearly marked again, and settings the user chose survive.
    expect(screen.getByText('SAMPLE DATA')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).isDemo).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /Data & settings/ }))
    expect(screen.getByRole('button', { name: 'LOADED' })).toBeDisabled()
  })

  it('corrects an activation date and moves the record to that month', () => {
    const now = new Date()
    const lead = makeLead('5-901', { name: 'Date Edit Customer' })
    const vetting = makeLead('5-902', { name: 'Vetting Customer' })
    let ws = { ...createEmptyWorkspace(now), leads: [lead, vetting] }
    ws = recordSale(ws, lead, 'Dated deal', now, 20_000)
    const saleId = ws.sales[0].id
    ws = updateSaleStage(ws, saleId, 'pending_confirmation', now)
    ws = updateSaleStage(ws, saleId, 'activated', now, 'ATT')
    ws = recordSale(ws, vetting, 'Vetting deal', now)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws))
    render(<App />)

    // A sale still in vetting has no activation date to edit.
    fireEvent.click(screen.getByRole('button', { name: /Sales pipeline/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit sale for Vetting Customer' }))
    expect(dialog().queryByLabelText(/ACTIVATION DATE/)).not.toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'CANCEL' }))

    fireEvent.click(screen.getByRole('button', { name: /Activations/ }))
    expect(screen.getByText('Dated deal')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit activation for Date Edit Customer' }))
    const dateField = dialog().getByLabelText(/ACTIVATION DATE/)
    expect(dateField).toHaveValue(localDayKey(now))
    // The picker cannot offer a day that has not happened yet.
    expect(dateField).toHaveAttribute('max', localDayKey(now))
    const earlier = new Date(now.getFullYear(), now.getMonth() - 2, 12)
    fireEvent.change(dateField, { target: { value: localDayKey(earlier) } })
    fireEvent.click(dialog().getByRole('button', { name: 'SAVE CHANGES' }))

    // It leaves this month, keeping the time of day it was recorded at.
    expect(screen.getByText('No activations this month yet.')).toBeInTheDocument()
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!).sales.find((sale: { packageName: string }) => sale.packageName === 'Dated deal')
    expect(localDayKey(new Date(saved.activatedAt))).toBe(localDayKey(earlier))
    expect(new Date(saved.activatedAt).getHours()).toBe(now.getHours())

    // ...and appears under the month it was moved to.
    fireEvent.change(screen.getByLabelText('Activation period'), { target: { value: 'all' } })
    const label = new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric' }).format(earlier)
    const moved = screen.getByRole('region', { name: `${label} activations` })
    expect(moved).toHaveTextContent('1 activated')
    fireEvent.click(within(moved).getByRole('button', { name: /activated/ }))
    expect(within(moved).getByText('Dated deal')).toBeInTheDocument()
  })

  it('restores saved work after unmount and remount', () => {
    const { unmount } = render(<App />)
    importRows('Persist Person Prospect Consumer 5-401 9001010000000')
    fireEvent.change(screen.getByLabelText('CUSTOMER NOTES'), { target: { value: 'A persistent note' } })
    unmount()
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Persist Person' })).toBeInTheDocument()
    expect(screen.getByLabelText('CUSTOMER NOTES')).toHaveValue('A persistent note')
    expect(screen.queryByText('SAMPLE DATA')).not.toBeInTheDocument()
  })
})
