# Requests Board State Machine (`requests.status`)

## Allowed Transitions (`from -> to : roles`)
- `draft -> pending_moderation`: `employer`, `admin`, `owner`
- `pending_moderation -> published`: `moderator_content`, `moderator_safety`, `admin`, `owner`
- `pending_moderation -> changes_requested`: `moderator_content`, `moderator_safety`, `admin`, `owner`
- `pending_moderation -> rejected`: `moderator_content`, `moderator_safety`, `admin`, `owner`
- `pending_moderation -> removed`: `moderator_safety`, `admin`, `owner`
- `changes_requested -> pending_moderation`: `employer`, `admin`, `owner`
- `published -> in_discussion`: `employer`, `system`, `admin`, `owner`
- `published -> paused`: `employer`, `moderator_safety`, `admin`, `owner`
- `published -> closed`: `employer`, `admin`, `owner`
- `published -> expired`: `system`, `admin`, `owner`
- `published -> removed`: `moderator_safety`, `admin`, `owner`
- `paused -> published`: `employer`, `admin`, `owner`
- `paused -> closed`: `employer`, `admin`, `owner`
- `in_discussion -> converted_to_deal`: `employer`, `system`, `admin`, `owner`
- `in_discussion -> published`: `employer`, `system`, `admin`, `owner`
- `in_discussion -> closed`: `employer`, `admin`, `owner`
- `in_discussion -> removed`: `moderator_safety`, `admin`, `owner`
- `converted_to_deal -> archived`: `employer`, `system`, `admin`, `owner`
- `closed -> archived`: `employer`, `system`, `admin`, `owner`
- `expired -> published` (1x renew): `employer`, `admin`, `owner`
- `expired -> archived`: `employer`, `system`, `admin`, `owner`
- `rejected -> archived`: `employer`, `system`, `admin`, `owner`
