# Security checklist

- [ ] Keep `AUTH_TOKEN_SECRET` and `TICKET_TOKEN_SECRET` private, different,
  and outside Git. `.env.example` contains placeholders only.
- [ ] Ticket tokens contain only the booking reference and issued-at time.
  HMAC-SHA256 signatures are checked in constant time; the browser QR encoder
  encodes this signed token without attendee personal data.
- [ ] Authorize check-in on the server for staff accounts; require the scanned
  booking to belong to the selected event and be paid.
- [ ] Change a paid booking to checked in with one conditional SQLite `UPDATE`;
  record the first check-in time so duplicate scans are rejected and explained.
- [ ] Limit login and check-in attempts per source IP.
- [ ] Send a restrictive Content-Security-Policy, `X-Content-Type-Options`,
  and `Referrer-Policy` on API and static responses.
- [ ] Run `npm test` locally and in GitHub Actions for pushes and pull requests.
