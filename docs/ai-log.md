# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: Build 1 prompt (docs/build-1.md)
- **What I asked: ** I asked AI chatbot to create events, ticket tiers, bookings with a capacity rule, a first-in-first-out waitlist, and fast lookup of a booking by its reference code. It runs in the terminal. No server, no database. By copying the AI instruction in docs/build-1.md
- **What came back:* It created scripts: benchmark-lookup.js, demo.js and src/domain: errors.js, ids.js, inventory.js, waitlistQueue.js (2)*
- **What was wrong (or "nothing"):* Nothing went wrong code ran successfully*

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** search and filter events by text, city, date range and price; sort by date, price or availability using a merge sort; the backlog written as user stories; your first automated tests.
- **What came back:** A file called sorting.js, eventSearch.js was added to src\domain, a test file housing eventSearch.test.js, inventory.test.js and sorting.test.js was created to help test our code as we carry on
- **What was wrong (or "nothing"):** One of my code caught an error in line 103 "eventSearch.test.js" which was meant to help test "S05 filters available events and sorts with the most seats left first" which failed because the code in eventSearch.test was filtered wrongly.

### Prompt 2:
- **What I asked:** I will like my "npm test" output to come in the manner below for easy readablity of the result. The below reference has a better readability copy it structuring only "I asked it to structure my "npm test" output to match the prototype provided for benchmarking and easy readability
- **What came back:**  The missing event-search tests in test/eventSearch.test.js was added to match test prototype.
- **What was wrong (or "nothing"):** All went well

### Prompt 3: Build 2 domain and search implementation
- **What I asked:** Add event creation metadata and publication, stable merge sort, event filtering and sorting, and tests for the Build 2 acceptance criteria.
- **What came back:** Added the domain search/sorting functions, event publication support, and 28 passing tests.
- **What was wrong (or "nothing"):** The Build 1 event model and demo did not include Build 2's required city, venue, date, and published state. I extended the event model and updated the demo to publish before booking.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, HTTP router and server, configuration, start script and tests.
- **What came back:** Added the requested docs, modules, script and tests.
- **What was wrong (or "nothing"):** I noticed PK (Primary Key) which uniquely identifies each record in a table and
FK (Foreign Key) which links a record to a related record in another table are missing.
- I encounter error EADDRINUSE while running npm start, troubleshoot using AI which remove the old server.

### Prompt 2: Build 3 server and lifecycle implementation
- **What I asked:** Implement the Build 3 state machine, parameterized router, Node HTTP server, static-file serving, port configuration, and tests.
- **What came back:** Added the server modules, protected static serving against traversal, covered state transitions and HTTP errors, and verified the suite.
- **What was wrong (or "nothing"):** The architecture document already had all three requested diagrams and layer permissions, so I left it unchanged. The new implementation passed the existing Build 2 tests as well as the Build 3 tests.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** Build an in-memory REST API for creating and publishing events, adding tiers, searching events, booking tickets, simulating payments, and cancelling unpaid bookings. Include API examples and tests.
- **What came back:** The API routes, repository, services, mock payment gateway, examples, and API tests were added. The first PowerShell `curl.exe` attempt to create an event returned `INVALID_JSON`.
- **What was wrong (or "nothing"):** PowerShell altered the JSON quotes when it was passed inline to `curl.exe`; the API itself was working. I updated the examples to send JSON from a temporary UTF-8 file and verified event creation returned `201 Created` with an event id. All 53 tests passed.

### Prompt 2: Troubleshooting the documented PowerShell request
- **What I asked:** Help diagnose why my event-creation request returned `INVALID_JSON`.
- **What came back:** A PowerShell-safe approach that writes the JSON body to a temporary UTF-8 file and sends it with `curl.exe --data-binary`.
- **What was wrong (or "nothing"):** The original inline `--data-raw "$BODY"` command did not preserve the JSON quotes in this PowerShell setup. The temporary-file method worked and returned `201 Created`.

## Build 5

### Prompt 1: SQLite persistence and oversell reproduction (docs/build-5.md)
- **What I asked:** Add the SQLite schema and repository, an idempotent seed script, persistent server storage, and a 50-request oversell demo without fixing the race yet.
- **What came back:** Added the SQLite-backed repository and server default, seed and oversell scripts, and persistence coverage; the demo produced 50 successful bookings for one seat.
- **What was wrong (or "nothing"):** Concurrent booking records exceeded capacity while stale writes left the sold count at 1. I left this race unfixed as requested so Build 5's fix can follow as a separate step.

### Prompt 2: Atomic ticket reservation (docs/build-5.md)
- **What I asked:** Fix the oversell race with a conditional SQLite update, report `SOLD_OUT` for losing bookings, and test 50 simultaneous attempts.
- **What came back:** The repository now reserves seats and inserts each booking in one transaction; the regression test expects one success and 49 `SOLD_OUT` results.
- **What was wrong (or "nothing"):** The first booking flow checked and updated inventory in separate calls, so competing requests could all pass the check. I moved the inventory decision into the conditional database update.

## Build 6

### Prompt 1: Frontend on mock data (docs/build-6.md)
- **What I asked:** Create the event browser, event details and checkout pages using accessible vanilla JavaScript, mock API functions, safe DOM construction, filtering, whole-cent price formatting, and a retryable mock payment.
- **What came back:** Added the responsive pages, mock events/API, DOM helper, sold-out tier handling, a 10-minute countdown, and a declined-payment retry flow.
- **What was wrong (or "nothing"):** The prompt did not set a seat-hold duration, so I chose 10 minutes and displayed that duration before checkout. The existing static-page test also expected the old placeholder heading, so I updated it for the new homepage.

## Build 7

### Prompt 1: Login, roles and connected app
- **What I asked:** Add scrypt password hashes, expiring HS256 bearer tokens, signup/login/current-user routes, server-side role and ownership guards, connected browser pages, and authentication/privacy tests.
- **What came back:** Added SQLite-backed accounts and login migration, token/password helpers, bearer-authenticated APIs, login/tickets/organizer pages, updated API examples, and Build 7 coverage. The full browser flow created and published an event, booked and paid as an attendee, then displayed the ticket.
- **What was wrong (or "nothing"):** The first migration-test edit was nested inside another test; I moved it to a top-level test and reran all 48 tests successfully. The Build 7 doc criteria say cross-attendee reads return `FORBIDDEN`, while the implementation prompt specifically requires `NOT_FOUND` for another attendee's booking; I followed the implementation prompt. The previous mock checkout countdown also had no matching server-side expiry in this build, so I removed the misleading countdown pending Build 8 expiry support.

## Build 8

### Prompt 1: Refunds, waitlist and expiry (docs/build-8.md)
- **What I asked:** Add the time-based refund policy, paid-booking cancellation, sold-out waitlists with timed offers, expiring unpaid holds, browser flows, and focused tests.
- **What came back:** Added the refund/clock modules, atomic seat release and status transitions, SQLite waitlist persistence and migration, maintenance job, API routes, and attendee UI for cancellation previews and offers.
- **What was wrong (or "nothing"):** The prompt did not specify hold or offer durations; I confirmed 10 minutes for each. The expired-hold path also needed to distinguish a system-expired booking from a user-cancelled booking so later payment attempts return `BOOKING_EXPIRED`. All 54 automated tests pass. The instructor-provided debugging exercise was not available yet.

## Build 9

### Prompt 1: QR check-in, CI and security (docs/build-9.md)
- **What I asked:** Add signed ticket tokens, staff-only check-in with atomic duplicate protection, security headers, IP rate limits, CI, and security documentation.
- **What came back:** Added token signing, atomic SQLite check-in timestamps, staff role checks, a paste/camera check-in page, rate limits, response headers, migration coverage, CI, secret-handling documentation, and QR display for paid tickets using the vendored encoder. The full automated suite passes.
- **What was wrong (or "nothing"):** The encoder was missing initially, so I followed the requested qrcode-generator 2.0.4 dependency and preserved its MIT notices when vendoring it. Browser preview, multiple unique QR images, print styling and check-in were exercised. This browser does not implement `BarcodeDetector`, so physical camera scanning was not verified; manual code entry works. Check-in also requires the event id to reject tickets for another event.

## Builds 1–9 follow-up audit

### Prompt 1: Verify the full capstone and fix confirmed gaps
- **What I asked:** Check the completed Builds 1–9 against their requirements and correct confirmed errors without broadening the product scope.
- **What came back:** Added organizer-owned event detail updates, event unpublishing and republishing through the API and organizer screen; added ownership, validation, unpublish and republish coverage; corrected the repository clone URL, role descriptions, and attendee booking privacy error code in the documentation.
- **What was wrong (or "nothing"):** The API and organizer screen had no event-update or unpublish flow despite the published acceptance criteria. The README pointed to a different repository and claimed organizer booking visibility and event-assigned staff features that the app did not provide. The Build 7 story also said `FORBIDDEN` for cross-attendee booking reads, while the implementation intentionally conceals those records with `NOT_FOUND`. A browser smoke test exposed a stale "Publishing..." button label when an event was unpublished; this was corrected. The instructor-provided debugging exercise remains unavailable, so its placeholder is not a completed write-up.