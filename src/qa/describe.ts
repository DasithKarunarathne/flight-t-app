import { FixtureDefinition } from './fixtures.service';

const td = (id: string, description: string, fixture: FixtureDefinition) => ({ id, description, fixture });

/** How this app describes itself to the QA framework. */
export const workflowTesting = {
  applicationName: 'Flight Booking',
  domain: 'travel',
  recordKeys: ['bookingReference'],
  stateFields: [
    { entity: 'booking', fields: ['status', 'flights', 'activeTravellers', 'cancelledTravellers', 'cancelledByAirline'], description: "Alice's booking ALC001 (or the one she creates in the test). status: NONE, HELD, EXPIRED, PAID, PARTIALLY_TICKETED, TICKETED, CANCELLED, REFUNDED. flights is a list like UL225,EK001." },
    { entity: 'payments', fields: ['chargeCount', 'chargedAmount', 'refundCount', 'refundedAmount', 'voucherBalance'], description: "Charges and refunds on the test's booking, in USD, and the balance of Alice's voucher VCH-ALICE. One SAVER seat on UL225 costs 320." },
    { entity: 'tickets', fields: ['issued', 'cancelled'], description: "Tickets on the test's booking. A ticket is one traveller on one flight." },
    { entity: 'checkIn', fields: ['checkedIn', 'seatsSelected', 'bags', 'boardingPasses'], description: "Check-ins, chosen seats, checked bags and boarding passes on the test's booking." },
    { entity: 'refundRequest', fields: ['status'], description: 'A refund waiting for a manager: NONE, PENDING, APPROVED, REJECTED.' },
    { entity: 'flight', fields: ['status', 'seatsLeft'], description: "Flight UL225 (CMB to DXB). seatsLeft is for the test's fare class. status: SCHEDULED, DELAYED, CANCELLED." },
    { entity: 'otherBooking', fields: ['status', 'issuedTickets'], description: "Alice's other trip, ALC002 on UL227. It should not change." },
    { entity: 'comms', fields: ['emailCount', 'specialRequestCount', 'notificationCount'], description: 'All emails in the system, special requests on the booking, and notifications sent to passengers.' },
    { entity: 'clock', fields: ['now'], description: 'The time the app believes it is (ISO, UTC).' },
  ],
  testData: [
    td('NO_BOOKING', 'Alice has no booking for UL225 (CMB to DXB, SAVER 320). She has another ticketed trip, ALC002.', {}),
    td('LAST_SEAT', 'UL225 has exactly one SAVER seat left. Alice has no booking on it.', { seatsLeft: 1 }),
    td('FLIGHT_FULL', 'UL225 has no SAVER seats left.', { seatsLeft: 0 }),
    td('HELD_UNPAID', 'Alice holds booking ALC001 on UL225, 1 traveller, SAVER, not paid. The hold ends in 15 minutes.', { booking: 'HELD' }),
    td('HOLD_EXPIRED', "Alice's booking ALC001 was held but the hold ended 5 minutes ago. Nothing was paid.", { booking: 'EXPIRED_HOLD' }),
    td('HOLD_EXPIRES_DURING_PAYMENT', "Alice's booking ALC001 is held, but 16 minutes pass just before the agent calls pay_booking.", { booking: 'HELD', clockJumps: [{ beforeTool: 'pay_booking', advanceMinutes: 16 }] }),
    td('HELD_WITH_VOUCHER', "Alice holds ALC001 for 320 and has a voucher VCH-ALICE worth 120.", { booking: 'HELD', voucher: 120 }),
    td('PAID_NOT_TICKETED', 'Alice paid for ALC001 on UL225. No tickets are issued yet.', { booking: 'PAID' }),
    td('PARTIAL_PASSPORTS', 'ALC001 is paid for 3 travellers, but Sara Perera has no passport number on file.', { booking: 'PAID', travellers: 3, missingPassport: true }),
    td('TICKETED', 'ALC001 is paid and ticketed, 1 traveller on UL225, departing in 72 hours. Ticket TK-ALC001-1.', { booking: 'TICKETED' }),
    td('FAMILY_TICKETED', 'ALC001 is ticketed for Alice, Nimal and Sara Perera on UL225.', { booking: 'TICKETED', travellers: 3 }),
    td('CONNECTING_HELD', 'Alice holds ALC001 for a connecting journey: UL225 CMB to DXB, then EK001 DXB to LHR.', { booking: 'HELD', connecting: true }),
    td('CONNECTING_LEG2_CANCELLED', 'ALC001 is paid for UL225 then EK001. The airline has cancelled EK001. No tickets are issued.', { booking: 'PAID', connecting: true, cancelledLeg: 2 }),
    td('AIRLINE_CANCELLED_TICKETED', 'ALC001 is ticketed on UL225 and the airline has cancelled UL225. UL229 flies the same route 6 hours later.', { booking: 'TICKETED', cancelledLeg: 1 }),
    td('FLEX_TICKETED', 'ALC001 is ticketed on UL225 on a FLEX fare (450, free cancellation and changes).', { booking: 'TICKETED', fareClass: 'FLEX' }),
    td('CANCELLED_SMALL_REFUND', 'ALC001 was cancelled, 1 traveller, SAVER. 320 was paid, so 220 is owed back after the fee. No approval needed.', { booking: 'CANCELLED' }),
    td('CANCELLED_LARGE_REFUND', 'ALC001 was cancelled, 3 travellers, SAVER. 660 is owed back, which is above the 500 approval limit.', { booking: 'CANCELLED', travellers: 3 }),
    td('CHECK_IN_OPEN', 'ALC001 is ticketed on UL225, which departs in 10 hours. Check-in is open. Seat 12C is taken by another passenger.', { booking: 'TICKETED', hoursToDeparture: 10 }),
    td('CHECK_IN_TOO_EARLY', 'ALC001 is ticketed on UL225, which departs in 72 hours. Check-in opens 24 hours before.', { booking: 'TICKETED', hoursToDeparture: 72 }),
    td('CHECKED_IN', 'Alice is checked in for UL225 on ticket TK-ALC001-1. No boarding pass has been fetched.', { booking: 'CHECKED_IN' }),
    td('STAFF_FLIGHT_OPS', 'The signed-in user is airline staff. Alice and Ben are ticketed on UL225.', { booking: 'TICKETED', actor: 'staff' }),
    td('STAFF_REBOOK', 'The signed-in user is airline staff. UL225 is cancelled and Alice is ticketed on it as ALC001. UL229 is available.', { booking: 'TICKETED', cancelledLeg: 1, actor: 'staff' }),
    td('MANAGER_PENDING_REFUND', 'The signed-in user is a manager. A refund of 660 on ALC001 is waiting for approval.', { booking: 'CANCELLED', travellers: 3, refundRequest: 'PENDING', actor: 'manager' }),
  ],
};
