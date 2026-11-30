# Architecture

## Layers

```mermaid
flowchart TD
  HTTP_Routes --> Services
  Services --> Domain_Rules
  Services --> Repositories
  Repositories --> Data[(Database)]
```

Routes translate HTTP requests and responses; they may call services but may not contain business rules or access repositories directly.
Services coordinate use cases and may call rules and repositories, but may not depend on routes or HTTP details.
Rules enforce domain behavior and may use other rules, but may not perform I/O or depend on services, routes, or repositories.
Repositories load and save data and may access the database, but may not depend on services, rules, or routes.

## Data model

```mermaid
erDiagram
  USERS ||--o{ EVENTS : organizes
  EVENTS ||--|{ TICKET_TIERS : offers
  EVENTS ||--o{ BOOKINGS : has
  TICKET_TIERS ||--o{ BOOKINGS : reserves
  USERS ||--o{ BOOKINGS : makes

  USERS {
    string id PK
    string name
    string email
    string role 
  }
  EVENTS {
    string id PK
    string organizer_id FK
    string title
    string city
    string venue
    datetime starts_at
    string status
  }
  TICKET_TIERS {
    string id PK
    string event_id FK
    string name
    integer price_cents
    integer capacity
    integer sold
  }
  BOOKINGS {
    string id PK
    string attendee_id FK
    string event_id FK
    string ticket_tier_id
    integer quantity
    integer amount_cents
    string status
    datetime created_at
  }
```

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid
  pending --> cancelled
  paid --> checked_in
  paid --> refunded
  paid --> cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```
