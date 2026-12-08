# Build 8 debugging exercise

> **Status: Completed for the scenario provided.** The reported defect is not
> present in the current capstone implementation; the mapping to the matching
> code and tests is recorded below.

## Exercise

The provided scenario describes an endpoint that lists published events. Its
repository method is asynchronous and returns a Promise, but the service tries
to filter the result before awaiting it. Diagnose the reported error, correct
the asynchronous flow, and verify event listing.

## Problem observed

- **Expected behavior:** The endpoint returns an array containing published
  events.
- **Actual behavior:** The endpoint returns an error instead of the event list.
- **Reported symptom:** `TypeError: events.filter is not a function`.

## Reproduction

In the scenario's affected project:

1. Inspect the published-events service method and confirm its repository
   method is asynchronous.
2. Start the application using that project's documented command.
3. Send a `GET` request to its published-events endpoint.
4. Observe the reported `TypeError` when the service calls `.filter()`.

The scenario refers to `findAll()` and `/events/published`. Neither name is
used by this capstone, so this exact reproduction applies to the supplied
scenario, not to the current project.

## Investigation

An async repository call returns a Promise. The affected service stored that
Promise in `events` and immediately called `events.filter(...)`. A Promise is
not an array and does not have the array `.filter()` method.

The corresponding flow in this capstone was checked:

- `GET /api/events` in `src/http/app.js` awaits `eventService.searchEvents(...)`.
- `searchEvents` in `src/services/eventService.js` awaits
  `repository.listEvents()` before filtering the returned array.
- The repository implementations expose `listEvents()`, not `findAll()`.

Therefore, the reported missing-`await` bug could not be reproduced in this
capstone; its equivalent asynchronous call is already awaited.

## Root cause

In the provided scenario, the service used the Promise itself as if it were
the resolved array. The missing `await` allowed execution to reach `.filter()`
before the repository result was available.

Conceptually, the defective code looked like this:

```js
const events = repository.findAll();
return events.filter((event) => event.status === 'published');
```

## Fix

Await the repository result before filtering:

```js
const events = await repository.findAll();
return events.filter((event) => event.status === 'published');
```

The capstone's equivalent implementation already follows this pattern:

```js
const events = await repository.listEvents();
const summaries = events.filter((event) => event.status === 'published');
```

No application-code change was needed for this reported issue.

## Verification

- **Checks run:** `npm test`.
- **Result:** All 63 tests passed.
- **Relevant coverage:** `test/build-4.test.js` exercises the HTTP event-search
  endpoint; `test/build-2.test.js` covers event filtering, empty results, and
  the search behavior.
- **Regression checks:** The service filters out events that are not published,
  and an empty result remains an empty array.

## What I learned

Async repository methods return Promises. Await their results before using
array operations such as `.filter()`. When investigating a reported bug, also
confirm that the affected names and code path actually exist in the project
being debugged instead of claiming a fix for code that is not present.
