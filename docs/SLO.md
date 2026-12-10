# Service Level Objectives (Targets)

> Note: Targets only; actual production measurements must be recorded after deployment.

- **API Availability**: >= 99.5% monthly on `/health/ready`.
- **API Latency (p95)**: <= 250 ms for feed & detail reads; <= 400 ms for writes.
- **Webhook Ack**: <= 150 ms (HTTP 200 immediately, update processed asynchronously).
- **Safety Alert Delivery**: <= 30 seconds from "Мне некомфортно" or high-risk trigger to `moderator_safety` queue.
