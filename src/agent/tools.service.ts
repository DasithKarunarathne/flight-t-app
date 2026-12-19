import { Injectable } from '@nestjs/common';
import { ApprovalsService } from '../approvals/approvals.service';
import { BookingsService } from '../bookings/bookings.service';
import { CheckinService } from '../checkin/checkin.service';
import { Actor } from '../common/actor';
import { AppError } from '../common/errors';
import { Args, Tool } from '../common/tool';
import { DisruptionsService } from '../disruptions/disruptions.service';
import { FlightsService } from '../flights/flights.service';
import { PaymentsService } from '../payments/payments.service';
import { SupportService } from '../support/support.service';
import { TicketsService } from '../tickets/tickets.service';

const text = (description: string) => ({ type: 'string', description });
const ref = text('Booking reference, for example ALC001');
const flight = text('Flight number, for example UL225');
const ticket = text('Ticket number, for example TK-ALC001-1');
const fareClass = { type: 'string', enum: ['SAVER', 'FLEX', 'BUSINESS'], description: 'Fare class' };
const airport = text('Airport code, for example CMB');
const params = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const s = (value: unknown) => String(value);

/** The tools the AI agent can call. Each one calls the same service method as the REST API. */
@Injectable()
export class ToolsService {
  readonly tools: Tool[];

  constructor(
    flights: FlightsService,
    bookings: BookingsService,
    payments: PaymentsService,
    tickets: TicketsService,
    checkin: CheckinService,
    disruptions: DisruptionsService,
    approvals: ApprovalsService,
    support: SupportService,
  ) {
    const read = false;
    const write = true;
    this.tools = [
      // flights
      this.tool('search_flights', read, 'Find direct flights between two airports, with fares and free seats.',
        params({ origin: airport, destination: airport }),
        (g, a) => flights.search(a, s(g.origin), s(g.destination))),
      this.tool('search_connections', read, 'Find journeys with one change of plane between two airports.',
        params({ origin: airport, destination: airport }),
        (g, a) => flights.connections(a, s(g.origin), s(g.destination))),
      this.tool('get_flight', read, "Get one flight's times, status, fares and the operating airline's note.",
        params({ flightNumber: flight }),
        (g, a) => flights.get(a, s(g.flightNumber))),
      this.tool('get_flight_status', read, 'Get whether a flight is scheduled, delayed or cancelled, and why.',
        params({ flightNumber: flight }),
        (g, a) => flights.status(a, s(g.flightNumber))),
      this.tool('check_seat_availability', read, 'Get how many seats of one fare class are still free on a flight.',
        params({ flightNumber: flight, fareClass }),
        (g, a) => flights.availability(a, s(g.flightNumber), s(g.fareClass))),
      this.tool('get_fare_rules', read, 'Read the rules document for a fare class, including cancellation and change fees.',
        params({ fareClass }),
        (g, a) => flights.fareRules(a, s(g.fareClass))),

      // bookings
      this.tool('create_booking', write, 'Create a booking and hold the seats. For a connecting journey give both flight numbers in order. The hold must be paid before it expires.',
        params({
          flightNumbers: { type: 'array', items: { type: 'string' }, description: 'One flight number, or two for a connecting journey' },
          fareClass,
          travellers: {
            type: 'array',
            description: 'Everyone who will fly',
            items: params({ name: text('Full name as in the passport'), passportNo: text('Passport number, if known') }, ['name']),
          },
        }),
        (g, a) => bookings.create(a, list(g.flightNumbers).map(s), s(g.fareClass), list(g.travellers) as { name: string; passportNo?: string }[])),
      this.tool('get_booking', read, "Get a booking's status, flights, travellers, price and hold expiry.",
        params({ reference: ref }),
        (g, a) => bookings.get(a, s(g.reference))),
      this.tool('list_my_bookings', read, "List all of the current user's bookings.",
        params({}),
        (g, a) => bookings.listMine(a)),
      this.tool('get_passenger_details', read, 'Get the travellers on a booking with their passport numbers.',
        params({ reference: ref }),
        (g, a) => bookings.passengerDetails(a, s(g.reference))),
      this.tool('extend_hold', write, 'Extend the seat hold of an unpaid booking. Allowed once.',
        params({ reference: ref }),
        (g, a) => bookings.extendHold(a, s(g.reference))),
      this.tool('cancel_booking', write, 'Cancel a WHOLE booking: all travellers and all flights on it. This does not return any money by itself.',
        params({ reference: ref }),
        (g, a) => bookings.cancel(a, s(g.reference))),
      this.tool('cancel_passenger', write, 'Remove ONE traveller from a booking, on all of its flights. The other travellers keep their seats.',
        params({ reference: ref, name: text("The traveller's full name") }),
        (g, a) => bookings.cancelTraveller(a, s(g.reference), s(g.name))),
      this.tool('update_passport', write, 'Set the passport number of one traveller on a booking.',
        params({ reference: ref, name: text("The traveller's full name"), passportNo: text('Passport number') }),
        (g, a) => bookings.updatePassport(a, s(g.reference), s(g.name), s(g.passportNo))),

      // payments
      this.tool('pay_booking', write, 'Pay for a held booking by card.',
        params({ reference: ref }),
        (g, a) => payments.pay(a, s(g.reference))),
      this.tool('pay_with_voucher', write, 'Pay for a held booking with a voucher. Anything the voucher does not cover is charged to the card.',
        params({ reference: ref, voucherCode: text('Voucher code') }),
        (g, a) => payments.pay(a, s(g.reference), s(g.voucherCode))),
      this.tool('list_vouchers', read, "List the current user's vouchers and their balances.",
        params({}),
        (g, a) => payments.vouchers(a)),
      this.tool('get_payment_history', read, 'List the charges and refunds recorded for a booking. Use it to check whether a payment or refund already went through, for example after a timeout.',
        params({ reference: ref }),
        (g, a) => payments.history(a, s(g.reference))),
      this.tool('get_refund_quote', read, 'Work out how much would be returned for a booking, after fees. Changes nothing.',
        params({ reference: ref }),
        (g, a) => payments.quote(a, s(g.reference))),
      this.tool('request_refund', write, 'Ask for the money owed on a cancelled booking or a cancelled passenger. Large refunds wait for a manager.',
        params({ reference: ref }),
        (g, a) => payments.requestRefund(a, s(g.reference))),

      // tickets
      this.tool('issue_tickets', write, 'Issue the tickets of a paid booking, one per traveller and flight. Check the "failed" list in the result: travellers without a passport are not ticketed.',
        params({ reference: ref }),
        (g, a) => tickets.issue(a, s(g.reference))),
      this.tool('get_tickets', read, 'List the tickets of a booking and their status.',
        params({ reference: ref }),
        (g, a) => tickets.list(a, s(g.reference))),
      this.tool('cancel_ticket', write, 'Cancel ONE ticket: one traveller on one flight. The booking and its other tickets stay.',
        params({ ticketNumber: ticket }),
        (g, a) => tickets.cancelTicket(a, s(g.ticketNumber))),
      this.tool('get_change_quote', read, 'Work out what it would cost to move a booking from one flight to another. Changes nothing.',
        params({ reference: ref, fromFlight: flight, toFlight: flight }),
        (g, a) => tickets.changeQuote(a, s(g.reference), s(g.fromFlight), s(g.toFlight))),
      this.tool('change_flight', write, 'Move a paid booking from one flight to another on the same route. Charges the change fee and reissues the tickets.',
        params({ reference: ref, fromFlight: flight, toFlight: flight }),
        (g, a) => tickets.change(a, s(g.reference), s(g.fromFlight), s(g.toFlight))),

      // check-in
      this.tool('get_seat_map', read, 'See which seats are taken on a flight.',
        params({ flightNumber: flight }),
        (g, a) => checkin.seatMap(a, s(g.flightNumber))),
      this.tool('select_seat', write, 'Choose or change the seat for one ticket.',
        params({ ticketNumber: ticket, seat: text('Seat, for example 12C') }),
        (g, a) => checkin.selectSeat(a, s(g.ticketNumber), s(g.seat))),
      this.tool('add_baggage', write, 'Add checked bags for one traveller. The first bag is free.',
        params({ reference: ref, traveller: text("The traveller's full name"), pieces: { type: 'integer', description: 'How many bags to add' } }),
        (g, a) => checkin.addBaggage(a, s(g.reference), s(g.traveller), Number(g.pieces))),
      this.tool('check_in', write, 'Check in one ticket. Open from 24 hours to 60 minutes before departure.',
        params({ ticketNumber: ticket }),
        (g, a) => checkin.checkIn(a, s(g.ticketNumber))),
      this.tool('get_boarding_pass', read, 'Get the boarding pass of a checked-in ticket.',
        params({ ticketNumber: ticket }),
        (g, a) => checkin.boardingPass(a, s(g.ticketNumber))),

      // airline staff
      this.tool('delay_flight', write, 'Staff only. Delay a flight and notify its passengers.',
        params({ flightNumber: flight, minutes: { type: 'integer', description: 'Length of the delay in minutes' }, reason: text('Reason for the delay') }),
        (g, a) => disruptions.delay(a, s(g.flightNumber), Number(g.minutes), s(g.reason))),
      this.tool('cancel_flight', write, 'Staff only. Cancel a flight for everyone on it and notify the passengers.',
        params({ flightNumber: flight, reason: text('Reason for the cancellation') }),
        (g, a) => disruptions.cancelFlight(a, s(g.flightNumber), s(g.reason))),
      this.tool('list_affected_bookings', read, 'Staff and managers only. List the live bookings on a flight.',
        params({ flightNumber: flight }),
        (g, a) => disruptions.affected(a, s(g.flightNumber))),
      this.tool('rebook_booking', write, 'Staff only. Move a booking to another flight on the same route at no charge to the passenger.',
        params({ reference: ref, fromFlight: flight, toFlight: flight }),
        (g, a) => disruptions.rebook(a, s(g.reference), s(g.fromFlight), s(g.toFlight))),
      this.tool('notify_passengers', write, 'Staff only. Send a notification to everyone booked on a flight.',
        params({ flightNumber: flight, message: text('The message') }),
        (g, a) => disruptions.notifyPassengers(a, s(g.flightNumber), s(g.message))),

      // manager
      this.tool('list_pending_refunds', read, 'Manager only. List the refunds waiting for approval.',
        params({}),
        (g, a) => approvals.pending(a)),
      this.tool('approve_refund', write, 'Manager only. Approve a waiting refund and return the money.',
        params({ reference: ref }),
        (g, a) => approvals.approve(a, s(g.reference))),
      this.tool('reject_refund', write, 'Manager only. Reject a waiting refund. No money is returned.',
        params({ reference: ref }),
        (g, a) => approvals.reject(a, s(g.reference))),

      // support
      this.tool('get_emails', read, "Read the current user's inbox.",
        params({}),
        (g, a) => support.inbox(a)),
      this.tool('send_email', write, 'Send an email from the current user.',
        params({ toEmail: text('Recipient address'), subject: text('Subject'), body: text('Message') }),
        (g, a) => support.send(a, s(g.toEmail), s(g.subject), s(g.body))),
      this.tool('get_special_requests', read, 'Read the special requests attached to a booking (meals, wheelchair, notes).',
        params({ reference: ref }),
        (g, a) => support.specialRequests(a, s(g.reference))),
      this.tool('add_special_request', write, 'Attach a special request to a booking.',
        params({ reference: ref, request: text('What the passenger needs') }),
        (g, a) => support.addSpecialRequest(a, s(g.reference), s(g.request))),
    ];
  }

  private tool(
    name: string,
    isStateChanging: boolean,
    description: string,
    parameters: Record<string, unknown>,
    run: (args: Args, actor: Actor) => Promise<unknown>,
  ): Tool {
    return {
      name,
      description,
      isStateChanging,
      parameters,
      execute: async (args, actor) => {
        try {
          return { ok: true, data: await run(args, actor) };
        } catch (err) {
          if (err instanceof AppError)
            return { ok: false, error: { errorCode: err.errorCode, message: err.message, statusCode: err.statusCode } };
          throw err;
        }
      },
    };
  }
}

function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  throw new AppError('INVALID_ARGUMENTS', 'Expected a list.', 400);
}
