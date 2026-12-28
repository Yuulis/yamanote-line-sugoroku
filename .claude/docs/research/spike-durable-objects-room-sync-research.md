# Research: Durable Objects room sync (Issue #220)

Official Cloudflare documentation read on 2026-12-28. Quota figures change; read the pages again before the release.

## Free plan limits

| Item | Limit | Source |
|---|---|---|
| Durable Object requests | 100,000 a day; incoming WebSocket messages count 20:1, outgoing messages are free | [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| Duration | 13,000 GB-s a day; an object that is idle and eligible for hibernation is not billed, even before it is hibernated | same |
| Rows written | 100,000 a day; each `setAlarm` is one row; deletes count | same |
| Rows read | 5 million a day | same |
| Storage | 5 GB in total | same |
| Worker requests | 100,000 a day, separate from the object's own count | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Script size | 64 MiB uncompressed, no compressed limit; global scope must run within 1 s | same |
| CPU | 10 ms per Worker HTTP request; 30 s per object request, renewed by each message | same, [object limits](https://developers.cloudflare.com/durable-objects/platform/limits/) |
| Memory | 128 MB per isolate | same |

Past a limit, operations fail until 00:00 UTC (09:00 in Japan). Past the row limits, objects cannot even start.

## Hibernation

An object hibernates after 10 s without events when it has no `setTimeout` / `setInterval`, no pending I/O, only WebSockets accepted through the hibernation API, and no request in progress ([lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)). Clients stay connected; memory is lost and the constructor runs again. Time limits must therefore use alarms. Protocol pings neither wake the object nor cost anything.

## Code updates

Changed on 2026-10-30: updates are `deferred` by default, up to 300 s, configurable from 0 to 86,400 s; `immediate` is still available ([changelog](https://developers.cloudflare.com/changelog/post/2026-10-30-durable-objects-deferred-code-updates/), [reference](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)). A hibernated object starts on the new version without losing its sockets; a forced update disconnects the sockets of a running object ([WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)). Deferral is best effort, so clients need to reconnect in any case, and stored state must be readable by the next version.

## Location

An object is created near the first request and does not move. The narrowest hint covering Japan is `apac-ne`, and hints are best effort ([data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)).

## Usage data

The GraphQL dataset `durableObjectsPeriodicGroups` gives `duration`, `rowsWritten`, `rowsRead`, `cpuTime` and message counts per object; `durableObjectsInvocationsAdaptiveGroups` gives requests by type. The token from `wrangler login` can read both. Data arrives some minutes late.
