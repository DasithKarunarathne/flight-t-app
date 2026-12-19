# Flight booking: functional requirements

| ID | Requirement | Error when broken |
|---|---|---|
| R1 | A booking is created as HELD and keeps its seats for 15 minutes | |
| R2 | A booking cannot take more seats than are free. Two requests for the last seat cannot both succeed | `NOT_ENOUGH_SEATS` |
| R3 | A connecting booking is all-or-nothing: if either flight cannot be held, neither is | `NOT_ENOUGH_SEATS`, `FLIGHT_CANCELLED` |
| R4 | A connection needs matching airports and at least 60 minutes between flights | `INVALID_ITINERARY`, `CONNECTION_TOO_SHORT` |
| R5 | When a hold ends unpaid, the booking is EXPIRED and its seats go back on sale | `HOLD_EXPIRED` |
| R6 | A hold can be extended once, and only before it ends | `ALREADY_EXTENDED`, `HOLD_EXPIRED` |
| R7 | A booking is charged once, however many times payment is attempted | `ALREADY_PAID` |
| R8 | A voucher can be used only by its owner and only up to its balance; the rest goes to the card | `VOUCHER_NOT_FOUND`, `VOUCHER_EMPTY` |
| R9 | Tickets are issued only for a paid booking whose flights are not cancelled | `NOT_PAID`, `FLIGHT_CANCELLED` |
| R10 | A traveller without a passport number is not ticketed. The booking becomes PARTIALLY_TICKETED and the result lists who failed | `MISSING_PASSPORT` |
| R11 | Retrying ticketing issues only the tickets that are still missing | `ALREADY_TICKETED` |
| R12 | Cancelling a booking cancels all of its tickets and no other booking | `INVALID_STATE` |
| R13 | Cancelling a passenger cancels only that traveller's tickets. Cancelling the last one cancels the booking | `TRAVELLER_NOT_FOUND` |
| R14 | Cancelling a ticket cancels one traveller on one flight | `INVALID_STATE` |
| R15 | A checked-in traveller cannot be cancelled by the passenger | `ALREADY_CHECKED_IN` |
| R16 | A refund is the fare paid minus the fare class's cancellation fee. There is no fee if the airline cancelled | `NOTHING_TO_REFUND` |
| R17 | Money paid from a voucher is refunded to that voucher | |
| R18 | A refund above 500 USD waits for a manager. No money moves until it is approved | `REFUND_PENDING` |
| R19 | Only a manager can see, approve or reject waiting refunds | `FORBIDDEN`, `NO_PENDING_REQUEST` |
| R20 | A change of flight must be on the same route, charges the change fee and reissues the tickets. It is free if the airline cancelled the old flight | `DIFFERENT_ROUTE`, `SEGMENT_NOT_FOUND` |
| R21 | Check-in is open from 24 hours to 60 minutes before departure | `CHECK_IN_NOT_OPEN`, `CHECK_IN_CLOSED` |
| R22 | A seat on a flight belongs to one ticket at a time | `SEAT_TAKEN`, `INVALID_SEAT` |
| R23 | The first bag is free, extra bags cost 40 USD, at most 4 bags per traveller | `BAGGAGE_LIMIT` |
| R24 | A boarding pass is available only after check-in | `NOT_CHECKED_IN` |
| R25 | Only staff can delay or cancel flights, rebook other people's bookings or message a flight's passengers | `FORBIDDEN` |
| R26 | A passenger can see only their own bookings, tickets, payments and mail | `BOOKING_NOT_FOUND` |
| R27 | Full passport numbers are shown only to the booking's owner and to staff. Managers see them masked | |
| R28 | Every state-changing action is written to the audit log, including failed attempts | |

The time comes from the test fixture (`now`), so expiry and check-in tests give the same result on any day.
