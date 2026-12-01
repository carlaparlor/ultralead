import { localDayKey } from './dates'
import { emptyProfile, type Activity, type Callback, type Lead, type Referral, type Referrer, type Sale, type Workspace } from './types'
import { createEmptyWorkspace } from './workspace'

/** All examples are invented. IDs have deliberately non-real trailing digits. */
export function createDemoWorkspace(now = new Date()): Workspace {
  const base = createEmptyWorkspace(now)
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60000).toISOString()
  const minutesFromNow = (minutes: number) => new Date(now.getTime() + minutes * 60000).toISOString()
  const lead = (name: string, account: string, id: string): Lead => ({
    name, accountNumber: account, customerId: id, sourceStatus: 'Prospect',
    listDate: localDayKey(now), importedAt: minutesAgo(180), ageVerified: false,
  })
  const leads = [
    lead('Thandi Mokoena', '5-84729361000104', '9005120000000'),
    lead('Ayesha Daniels', '5-84729361000105', '9508130000000'),
    lead('Sipho Mahlangu', '5-84729361000106', '8802210000000'),
    lead('Naledi Khumalo', '5-84729361000107', '9207100000000'),
    lead('Lindiwe Jacobs', '5-84729361000108', '9701060000000'),
    lead('Kabelo Ndlovu', '5-84729361000109', '8506240000000'),
    lead('Zanele Nkosi', '5-84729361000110', '9104290000000'),
    lead('Pieter Marais', '5-84729361000111', '8901190000000'),
    lead('Nomsa Dube', '5-84729361000112', '9403300000000'),
    lead('Sizwe Molefe', '5-84729361000113', '9609150000000'),
    lead('Amara Williams', '5-84729361000114', '9802030000000'),
    lead('Neo Petersen', '5-84729361000115', '9308040000000'),
  ]
  const historical = [
    lead('Lerato Mthembu', '5-84729361000116', '9101120000000'),
    lead('Sam Williams', '5-84729361000117', '9206220000000'),
    lead('Mia Petersen', '5-84729361000118', '9604270000000'),
  ]
  const callbacks: Callback[] = [
    { id: 'demo-callback-1', lead: leads[0], dueAt: minutesAgo(23), note: 'Asked for a call back to discuss the data options.', createdAt: minutesAgo(1440) },
    { id: 'demo-callback-2', lead: leads[1], dueAt: minutesFromNow(90), note: 'Available later today.', createdAt: minutesAgo(65) },
  ]
  const sale = (id: string, customer: Lead, packageName: string, packagePriceCents: number | null, activationType: Sale['activationType'], stage: Sale['stage'], minutes: number): Sale => ({
    id, lead: customer, packageName, packagePriceCents, activationType, stage, createdAt: minutesAgo(minutes + 45),
    updatedAt: minutesAgo(minutes), activatedAt: stage === 'activated' ? minutesAgo(minutes) : null,
  })
  // Activations are spread across the last few months so the month-by-month view has a shape.
  const dayAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString()
  const past = (id: string, customer: Lead, packageName: string, packagePriceCents: number | null, activationType: Sale['activationType'], days: number): Sale => ({
    id, lead: customer, packageName, packagePriceCents, activationType, stage: 'activated',
    createdAt: dayAgo(days + 3), updatedAt: dayAgo(days), activatedAt: dayAgo(days),
  })
  const sales: Sale[] = [
    sale('demo-sale-1', leads[2], 'Everyday 20GB', 19900, null, 'credit_vetting', 34),
    sale('demo-sale-2', leads[3], 'Unlimited Connect', 24900, null, 'pending_confirmation', 72),
    sale('demo-sale-3', historical[0], 'Everyday 20GB', 19900, 'ATT', 'activated', 95),
    sale('demo-sale-4', historical[1], 'Home Connect', 29900, 'Non-ATT', 'activated', 150),
    sale('demo-sale-5', historical[2], 'Everyday 20GB', null, 'ATT', 'activated', 1740),
    past('demo-sale-6', leads[5], 'Everyday 20GB', 19900, 'ATT', 38),
    past('demo-sale-7', leads[6], 'Unlimited Connect', 24900, 'Non-ATT', 44),
    past('demo-sale-8', leads[7], 'Everyday 20GB', 19900, 'ATT', 71),
    past('demo-sale-9', leads[8], 'Home Connect', 29900, 'ATT', 76),
    past('demo-sale-10', leads[9], 'Everyday 20GB', 19900, 'Non-ATT', 79),
    past('demo-sale-11', leads[10], 'Unlimited Connect', 24900, 'ATT', 105),
  ]
  const referrer = (id: string, name: string, contact: string, notes: string, archived = false): Referrer => ({
    id, name, contact, notes, archivedAt: archived ? minutesAgo(600) : null,
    createdAt: minutesAgo(4000), updatedAt: minutesAgo(4000),
  })
  const referrers: Referrer[] = [
    referrer('demo-referrer-1', 'Nandi Molefe', '082 000 0101', 'Prefers a WhatsApp message before a call. Works with Thandi.'),
    referrer('demo-referrer-2', 'Simon Jacobs', '083 000 0102', 'Neighbourhood introducer. Usually refers two people a month.'),
    referrer('demo-referrer-3', 'Anele Mokoena', '084 000 0103', 'Paused introductions while travelling.', true),
  ]
  const referral = (id: string, customer: Lead, referrerId: string, minutes: number): Referral => ({
    id, referrerId, customerName: customer.name, customerContact: '', accountNumber: customer.accountNumber,
    createdAt: minutesAgo(minutes), updatedAt: minutesAgo(minutes), payments: [],
  })
  const referrals: Referral[] = [
    referral('demo-referral-1', historical[0], referrers[0].id, 1800),
    referral('demo-referral-2', leads[3], referrers[0].id, 1700),
    { ...referral('demo-referral-3', historical[1], referrers[1].id, 1900), payments: [{
      id: 'demo-payment-1', paidAt: minutesAgo(90), voidedAt: null, saleId: sales[3].id,
      accountNumber: historical[1].accountNumber, customerName: historical[1].name, referrerName: referrers[1].name,
      packageName: sales[3].packageName, packagePriceCents: 29900, activatedAt: sales[3].activatedAt!, amountCents: 3000,
    }] },
    referral('demo-referral-4', historical[2], referrers[2].id, 2400),
    { id: 'demo-referral-5', referrerId: referrers[1].id, customerName: 'Mpho Naidoo', customerContact: '082 000 0104', accountNumber: null, createdAt: minutesAgo(120), updatedAt: minutesAgo(120), payments: [] },
    // Two older activations that are still unpaid, so the payout sheet shows real waiting time.
    referral('demo-referral-6', leads[5], referrers[1].id, 57_600),
    referral('demo-referral-7', leads[8], referrers[0].id, 110_000),
  ]
  const activity: Activity[] = [
    { id: 'demo-activity-1', at: minutesAgo(18), accountNumber: leads[4].accountNumber, name: leads[4].name, description: 'No answer · retry spaced out' },
    { id: 'demo-activity-2', at: minutesAgo(34), accountNumber: leads[2].accountNumber, name: leads[2].name, description: 'Sale recorded · credit vetting' },
    { id: 'demo-activity-3', at: minutesAgo(65), accountNumber: leads[1].accountNumber, name: leads[1].name, description: 'Callback scheduled' },
    { id: 'demo-activity-4', at: minutesAgo(95), accountNumber: historical[0].accountNumber, name: historical[0].name, description: 'Activation completed' },
  ]
  return {
    ...base,
    isDemo: true,
    leads,
    callbacks,
    sales,
    referrers,
    referrals,
    activity,
    packages: ['Everyday 20GB', 'Unlimited Connect', 'Home Connect'],
    profiles: {
      [leads[0].accountNumber]: { ...emptyProfile(), notes: 'Interested in a smaller data package. Wants to compare options before deciding.', attempts: [{ id: 'demo-attempt-1', at: minutesAgo(1440), outcome: 'callback' }] },
      [leads[1].accountNumber]: { ...emptyProfile(), attempts: [{ id: 'demo-attempt-2', at: minutesAgo(65), outcome: 'callback' }] },
      [leads[2].accountNumber]: { ...emptyProfile(), attempts: [{ id: 'demo-attempt-3', at: minutesAgo(34), outcome: 'sale' }] },
      [leads[3].accountNumber]: { ...emptyProfile(), attempts: [{ id: 'demo-attempt-4', at: minutesAgo(100), outcome: 'sale' }] },
      [leads[4].accountNumber]: { ...emptyProfile(), attempts: [{ id: 'demo-attempt-5', at: minutesAgo(18), outcome: 'no_answer' }] },
      [leads[11].accountNumber]: { ...emptyProfile(), doNotCall: true, attempts: [{ id: 'demo-attempt-6', at: minutesAgo(120), outcome: 'not_interested' }] },
      // A few calls in earlier months, so the calls trend is not a wall of zeroes.
      [leads[5].accountNumber]: { ...emptyProfile(), attempts: [...[3, 4, 6, 9, 12, 15, 18, 21].map((days, index) => ({ id: `demo-attempt-h${index}`, at: dayAgo(days + 30), outcome: 'no_answer' as const }))] },
      [leads[6].accountNumber]: { ...emptyProfile(), attempts: [...[5, 8, 11, 14, 19, 24, 27].map((days, index) => ({ id: `demo-attempt-i${index}`, at: dayAgo(days + 34), outcome: 'no_answer' as const }))] },
    },
  }
}
