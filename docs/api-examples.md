# API examples (Build 7)

Every call the API supports, with `curl.exe`, in the order you would use them.
Set the signing secret before starting the server:

```powershell
$env:AUTH_TOKEN_SECRET = "replace-this-with-a-long-random-secret"
npm start          # listens on http://localhost:3000
```

The API persists events and bookings in SQLite. Never commit the signing
secret. Copy the event id, tier id, and booking reference from each response
into the variables below.

## Sign up and authenticate

Set the base URL and sign up organizer and attendee accounts:

```powershell
$API = "http://localhost:3000"
$ORGANIZER = Invoke-RestMethod -Method Post -Uri "$API/api/auth/signup" `
  -ContentType "application/json" `
  -Body (@{ email = "organizer@example.test"; password = "organizer-password"; role = "organizer" } | ConvertTo-Json)
$ATTENDEE = Invoke-RestMethod -Method Post -Uri "$API/api/auth/signup" `
  -ContentType "application/json" `
  -Body (@{ email = "attendee@example.test"; password = "attendee-password"; role = "attendee" } | ConvertTo-Json)
$ORGANIZER_TOKEN = $ORGANIZER.token
$ATTENDEE_TOKEN = $ATTENDEE.token
```

Log in later with the same credentials and inspect the authenticated account:

```powershell
$LOGIN = Invoke-RestMethod -Method Post -Uri "$API/api/auth/login" `
  -ContentType "application/json" `
  -Body (@{ email = "attendee@example.test"; password = "attendee-password" } | ConvertTo-Json)
curl.exe -i "$API/api/auth/me" -H "Authorization: Bearer $($LOGIN.token)"
```

Windows PowerShell can remove quotes from JSON passed directly as a `curl.exe`
data argument. This helper writes JSON to a temporary UTF-8 file, then lets
`curl.exe` read the exact JSON from that file:

```powershell
function Invoke-TicketingApiJson {
  param(
    [string]$Uri,
    [string]$Token,
    [string]$Method = "POST",
    [object]$Body
  )

  $bodyFile = [System.IO.Path]::GetTempFileName()
  $json = ConvertTo-Json -InputObject $Body -Compress -Depth 10
  [System.IO.File]::WriteAllText(
    $bodyFile,
    $json,
    [System.Text.UTF8Encoding]::new($false)
  )

  try {
    curl.exe -i -X $Method "$Uri" `
      -H "Content-Type: application/json" `
      -H "Authorization: Bearer $Token" `
      --data-binary "@$bodyFile"
  } finally {
    Remove-Item -LiteralPath $bodyFile -Force
  }
}
```

## Errors

Every error has the same shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "There are not enough tickets available." } }
```

| Code | Status | When |
|---|---:|---|
| `VALIDATION`, `INVALID_JSON` | 400 | Input is missing or invalid |
| `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 401 | Missing or invalid bearer token or credentials |
| `EMAIL_TAKEN` | 409 | Email is already registered |
| `PAYMENT_DECLINED` | 402 | Mock payment declined; booking stays pending |
| `FORBIDDEN` | 403 | Caller does not own the event or booking |
| `NOT_FOUND` | 404 | Event, tier, booking, or route does not exist |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | Request conflicts with available inventory or booking state |

## 1. Create an event (organizer)

```powershell
Invoke-TicketingApiJson -Uri "$API/api/events" -Token $ORGANIZER_TOKEN -Body @{
  title = "Lagos Tech Meetup"
  city = "Lagos"
  venue = "Civic Center"
  date = "2026-12-05T17:00:00"
}
```

`201` with the new draft event. Copy its `id`:

```powershell
$EVENT_ID = "<event-id-from-response>"
```

## 2. Add a ticket tier (organizer)

`priceCents` is a whole number of cents (or kobo).

```powershell
Invoke-TicketingApiJson -Uri "$API/api/events/$EVENT_ID/tiers" -Token $ORGANIZER_TOKEN -Body @{
  name = "General"
  priceCents = 500000
  capacity = 100
}
```

`201` with the tier, `sold: 0`. Copy its `id`:

```powershell
$TIER_ID = "<tier-id-from-response>"
```

## 3. Publish the event (organizer)

```powershell
curl.exe -i -X POST "$API/api/events/$EVENT_ID/publish" `
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

`200` with `"status":"published"`. An event with no tiers gets `409
INVALID_STATE`.

## 4. Search published events (anyone)

All query parameters are optional: `q` searches title or venue, `city` filters
by city, `from` and `to` filter dates, `maxPriceCents` sets the maximum ticket
price, `onlyAvailable=true` hides sold-out events, and `sort` accepts `date`
(default), `price`, or `availability`.

```powershell
curl.exe -i "$API/api/events?q=tech&city=lagos&maxPriceCents=600000&onlyAvailable=true&sort=price"
```

`200` with an array of matching published events. Drafts are not listed.

## 5. Book tickets (attendee)

```powershell
Invoke-TicketingApiJson -Uri "$API/api/bookings" -Token $ATTENDEE_TOKEN -Body @{
  eventId = $EVENT_ID
  tierId = $TIER_ID
  quantity = 2
}
```

`201` with a `pending` booking, its `amountCents`, and its `reference`. Copy the
reference:

```powershell
$BOOKING_REFERENCE = "<reference-from-response>"
```

## 6. Pay for a booking (the attendee who made it)

The mock gateway never receives a card number. Send `{"decline":true}` to
simulate a declined payment; the booking stays pending and can be retried:

```powershell
Invoke-TicketingApiJson -Uri "$API/api/bookings/$BOOKING_REFERENCE/pay" -Token $ATTENDEE_TOKEN -Body @{
  decline = $true
}
```

`402 PAYMENT_DECLINED` indicates the simulated decline.

To simulate a successful payment, send `{"decline":false}`:

```powershell
Invoke-TicketingApiJson -Uri "$API/api/bookings/$BOOKING_REFERENCE/pay" -Token $ATTENDEE_TOKEN -Body @{
  decline = $false
}
```

`200` with `"status":"paid"`. Only the attendee who created the booking can
pay it. Paying again is rejected with `409 INVALID_TRANSITION` and does not
charge a second time.

## 7. Cancel an unpaid booking (the attendee who made it)

Create another booking using step 5, then replace `$BOOKING_REFERENCE` with
that second booking's reference before running the cancellation command. Do not
cancel the reference from step 6 if you successfully paid it.

```powershell
curl.exe -i -X POST "$API/api/bookings/$BOOKING_REFERENCE/cancel" `
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

`200` with `"status":"cancelled"`. Paid bookings cannot be cancelled by this
endpoint.

## View your tickets

Only the signed-in attendee's own booking records are returned:

```powershell
curl.exe -i "$API/api/bookings" -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

## Health check

```powershell
curl.exe -i "$API/health"
```
