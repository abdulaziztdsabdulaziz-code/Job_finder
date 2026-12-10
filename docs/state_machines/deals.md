# Deals State Machine (`deals.status`)

## Allowed Transitions (`from -> to : roles`)
- `created -> awaiting_confirmation`: `system`, `employer`, `admin`, `owner`
- `awaiting_confirmation -> active`: `worker`, `system`, `admin`, `owner`
- `awaiting_confirmation -> cancelled`: `worker`, `employer`, `admin`, `owner`
- `active -> submitted`: `worker`, `admin`, `owner`
- `active -> paused`: `worker`, `employer`, `moderator_safety`, `admin`, `owner`
- `active -> disputed`: `worker`, `employer`, `admin`, `owner`
- `active -> cancelled`: `employer`, `moderator_safety`, `admin`, `owner`
- `paused -> active`: `worker`, `employer`, `moderator_safety`, `admin`, `owner`
- `paused -> disputed`: `worker`, `employer`, `admin`, `owner`
- `paused -> cancelled`: `moderator_safety`, `admin`, `owner`
- `submitted -> revision_requested`: `employer`, `admin`, `owner`
- `submitted -> accepted`: `employer`, `admin`, `owner`
- `submitted -> disputed`: `worker`, `employer`, `admin`, `owner`
- `revision_requested -> active`: `worker`, `system`, `admin`, `owner`
- `revision_requested -> submitted`: `worker`, `admin`, `owner`
- `revision_requested -> disputed`: `worker`, `employer`, `admin`, `owner`
- `accepted -> completed`: `employer`, `system`, `admin`, `owner`
- `disputed -> resolved`: `moderator_safety`, `admin`, `owner`
- `resolved -> completed`: `moderator_safety`, `admin`, `owner`
- `resolved -> cancelled`: `moderator_safety`, `admin`, `owner`
