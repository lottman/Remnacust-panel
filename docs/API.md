# Remnacust API

Области действия `serverSpeedLimitMbps`, общей скорости и квот хостов/тегов: [HOST-LIMITS.md](HOST-LIMITS.md). Скорость — целые Mbps (Мбит/с), квоты API — байты; поле Brutal `speedLimitMbps` самого хоста не является серверным ограничителем.

This is a technical reference for integrators. The generated in-panel API reference contains the complete catalog and current access rules. Administrator workflows are documented in the [operator guide](../panel/frontend/public/documentation/guide-en.md).

Full request/response schemas: [openapi.json](../panel/backend/openapi.json). The panel also exposes a separate API reference with searchable operations, schemas and events.

## Authentication and permissions

Send an API token using `Authorization: Bearer TOKEN`. An endpoint marked `api-token` still requires its scope and allowed resource selection. `admin` methods require an administrator session, `public` methods have their own public flow, and `special` methods use the authentication described by OpenAPI. A wildcard token does not bypass admin-only routes. Never put a token in a URL or in client subscription content.

The first administrator registration requires the setup token generated inside the panel container. See the [installation instructions](../README.en.md#installation) for the operator command.

Ordinary authenticated JSON requests are limited to 8 MiB. Administrator sessions can send up to 100 MiB. API tokens can use that limit on configuration profile and subscription template create or update routes when they have the required grants. A busy server can return 503 with `Retry-After` for concurrent larger JSON requests.

The raw subscription API checks device limits and blocks without enrolling devices, updating their metadata or creating HWID-specific host identities. Device enrollment remains available through the normal subscription flow or an explicitly authorized HWID write operation.

The Home dashboard does not poll database diagnostics. The internal administrator-only `GET /api/system/diagnostics` returns a bounded snapshot of connections, active queries, lock waits and idle transactions for the current application role and database. It never returns SQL text, connection addresses or credentials. API tokens, including global `*`, cannot call it; no monitoring grant is added to token presets. Successful samples are shared for 15 seconds per process, failures for five seconds, and responses use `Cache-Control: no-store`. Unknown statistics are explicitly distinguished from measured zero. This internal endpoint is excluded from the generated API-token catalog.

`PATCH /api/config-profiles` requires both `config-profiles:update` and `config-profiles:get`; `PATCH /api/subscription-templates` requires both `subscription-template:update` and `subscription-template:get`. These mutations return the full stored content, so write-only tokens receive 403 before any update, revision, cache invalidation or node synchronization. Existing tokens with only the update grant must add the matching get grant. For each resource, `resource:write` covers update, `resource:read` covers get, and `resource:*` or global `*` covers both. Administrator sessions and response schemas are unchanged. Cloning an existing subscription template also requires its get grant in addition to create.

Node responses retain inbound metadata but return `configProfile.activeInbounds[].rawInbound: null` and `proxyUrl: null` to API tokens, including wildcard tokens. Administrator sessions retain the full configuration; the Proxy URL editor masks its value by default and allows revealing and editing it. Management-route diagnostics show sanitized addresses and proxy/direct mode without SOCKS credentials.

Mutations that return an existing full user require `users:by-id` in addition to their action grant: `PATCH /api/users` (`users:update`) and `POST /api/users/{userId}/actions/enable`, `/disable`, `/reset-traffic`, `/extend`, `/revoke` (`users:enable`, `users:disable`, `users:reset-traffic`, `users:extend`, `users:revoke-subscription`). `users:read`, `users:*` or global `*` satisfies the read requirement; `users:write`, `users:resolve`, tags and subscription-link read grants do not. This also applies to password-only revocation because its full response retains the existing subscription URL. Existing action-only tokens must add `users:by-id`; the Users management preset already includes it. Creating a user intentionally returns newly generated credentials and does not need an existing-user read grant. User deletion and bulk actions returning no user credentials keep their existing requirements.

`PATCH /api/external-squads` requires `external-squads:update` plus `external-squads:get`. `POST /api/external-squads/actions/reorder` requires `external-squads:reorder` plus `external-squads:list`, because its response contains the full stored settings of all squads. `external-squads:read`, `external-squads:*` or global `*` satisfies these read requirements. Existing update-only or reorder-only tokens must add the matching read grant. Creation, membership actions, tags and deletion keep their existing requirements. All these read checks return 403 before service invocation; administrator sessions and response contracts remain unchanged.

## Node control addresses

New clients should use the ordered `controlAddresses: [{ address, enabled }]` list for node control. IPv4, IPv6 and hostnames are accepted, with at most 65 unique normalized addresses including disabled entries. Address values contain no URL scheme, port or path. The node API port and configured SOCKS5 proxy apply to all enabled candidates.

Read the node first and return its `controlRevision` when updating `controlAddresses`; a stale revision requires a fresh read and review. Saved addresses are retained: omitting an existing address disables it rather than deleting its history. The UI makes saved address text read-only and uses enable switches and ordering controls.

Legacy `address` and `ips` remain on the wire for existing clients. Existing primary and MANAGEMENT/RESERVE addresses seed the enabled list; other metadata IPs seed disabled entries. Do not treat every metadata IP as permission to probe a node API.

Node responses expose `hasProxy` to indicate configuration even when `proxyUrl` is redacted for an API token. The flag is not a health result. Route status reports the current address and observation time without proxy credentials. A proxy error never permits an automatic direct bypass.

## Temporary subscription failures

Public configuration delivery distinguishes missing subscriptions from transient failures. A failed user, device or host query returns HTTP 503 with `Retry-After: 30`; a genuinely missing user remains HTTP 404. Subscription-info queries also reject host-query failures instead of returning a successful response with missing connection keys. Error responses do not expose the SQL query, credentials or internal panel address.

## Access presets

The token editor offers the following access presets. Applying a preset does not modify existing tokens until the operator saves it.

| Preset | Access |
| --- | --- |
| Users | 30 fixed `users:` grants: user reads, creation, updates including FROZEN/ACTIVE, deletion, subscription credentials and links, traffic resets, expiry changes and bulk user actions. No HWID administration, infrastructure, squad/domain catalogs, panel settings, backups or token administration. Select those separately if required. |
| Subscription page | Only `system:metadata`, `subscriptions:subpage-config`, `subscription-page-configs:get` and `subscription-page-configs:list`. |
| Read only | Current token-accessible read operations; these can include stored credentials and configurations. It is not an anonymous monitoring role. |
| Full | Global `*`, including future token-accessible operations. Administrator-only routes remain excluded. |

The editor reports missing read dependencies before token creation or permission updates. It never adds them silently. Existing tokens are not automatically expanded. Resource access restrictions remain in effect in addition to endpoint grants.

## Subscription domains and CDN

Manage public subscription hostnames through the `subscription-domains` resource. A primary domain may be the default; a CDN domain belongs to one primary domain and cannot be the default. The stable domain UUID can be assigned to a user as `subscriptionDomainUuid`. When a request comes through a registered CDN hostname, DAT links retain that hostname. Unregistered `Host` and forwarded-host headers are never trusted. See [SUBSCRIPTION-DOMAINS.md](SUBSCRIPTION-DOMAINS.md) for request fields and deployment rules.

The list response also reports `environment`: `synced`, `unavailable`, `invalid` or `conflict`. Primary-domain changes synchronize `SUB_PUBLIC_DOMAIN` through the authenticated local installer service; this does not expose filesystem paths or environment contents. A failed host write rejects the change instead of reporting a successful `.env` update. CDN changes do not modify this variable. The existing scopes and admin-only boundaries remain unchanged.

| Method | Path | Scope | Resource |
|---|---|---|---|
| GET | `/api/subscription-domains` | `subscription-domains:list` | `subscription-domains` |
| GET | `/api/subscription-domains/{uuid}` | `subscription-domains:get` | `subscription-domains` |
| POST | `/api/subscription-domains` | `subscription-domains:create` | `subscription-domains` |
| PATCH | `/api/subscription-domains/{uuid}` | `subscription-domains:update` | `subscription-domains` |
| DELETE | `/api/subscription-domains/{uuid}` | `subscription-domains:delete` | `subscription-domains` |

CDN domain records expose computed `publicBaseUrl` and `requestHeaderName`. The latter is an individual neutral name for a CDN origin request header; primary domains return `null`. Its value is the CDN UUID. The name is derived with the private installation key; rotating APP_SECRET changes it and requires updating the CDN header name. New user, API and template URLs use the CDN hostname and configured public prefix directly, without `/cdn/<domain-uuid>`. Previously issued path selectors remain accepted. See [CDN setup and migration](SUBSCRIPTION-DOMAINS.md). The public resolver returns only a registered CDN’s UUID, public base and neutral header name; it grants no user access and exposes no origin or panel address. Subscription pages request resolver version `2` for plain public bases; the default response retains legacy metadata for older pages.

## User subscription links

User cards show one ordinary link and a CDN link for the selected primary domain, each with its own QR action. Choosing a CDN selects the preferred URL, without creating another subscription or changing status, expiry, HWID or quotas. The original `subscriptionUrl` field remains available. On the public subscription page, copied URLs, QR codes and app imports retain the origin used to open the page, including a personal device token when present.

| GET path | Exact token scope |
|---|---|
| `/api/users/{userId}/subscription-links` | `users:subscription-links` |
| `/api/users/{userId}/subscription-links/primary` | `users:subscription-links-primary` |
| `/api/users/{userId}/subscription-links/cdn` | `users:subscription-links-cdn` |

`userId` is the numeric user ID. All three routes accept optional `domainUuid`, limited to that user's assigned primary domain and its CDN aliases (or the default primary when unassigned). The combined route also accepts `kind=PRIMARY` or `kind=CDN`. Narrow routes reject a `kind` override. A CDN-only request returns an empty list when no CDN is configured, and never substitutes the primary URL.

The response is `{response:{primaryDomainUuid,links:[{domainUuid,name,domain,kind,url,isSelected}]}}`, with `Cache-Control: private, no-store`. It contains no origin configuration, panel address or setup header. These are protected operator endpoints; they do not activate expired or frozen users. The token editor has separate presets for all links, ordinary only and CDN only. Existing token scopes are unchanged until edited; `users:read` already grants all read operations in that resource.

The domain catalog independently accepts `kind` and `parentUuid`: `/api/subscription-domains?kind=CDN&parentUuid=<primary UUID>`. A parent filter implies CDN; combining it with `kind=PRIMARY` is invalid. Catalog read access alone cannot retrieve user subscription keys. At most one CDN record may belong to a primary domain, enforced transactionally during creates and moves. Existing excess aliases are not deleted automatically; combined/CDN user-link responses report `SUBSCRIPTION_DOMAIN_CDN_LIMIT` until the excess is removed. Primary-only access remains available.

## Panel-only migration operations

User export and import require an administrator session and do not accept API tokens, including wildcard tokens. These operations are excluded from the token catalog. See [user migration](USER-MIGRATION.md) for the request format, credential handling and result counts.

## Расход подписчика / Subscriber traffic

`GET /api/limits/user-usage?userId=871` возвращает один снимок данных для уведомлений. Укажите числовой ID подписчика. Достаточно права `limits:user-usage`. Подходят также `limits:read`, `limits:*` и полный доступ `*`. Если ранее в редакторе отмечали конкретные методы, добавьте новое право в настройках API-токена. Перевыпуск ключа не требуется.

- `response.account` содержит расход по тарифу. `response.status` может оставаться `ACTIVE`, когда лимит отдельного хоста или тега уже исчерпан.
- В `response.limits` найдите `kind=TAG` и нужный `key` общего лимита или `kind=HOST` и UUID хоста. Поле `hostUuids` перечисляет участвующие хосты, назначенные подписчику. Для общего лимита отправляйте одно уведомление по тегу. Складывать расход тарифа, тегов и хостов нельзя.
- Отслеживайте переход `exhausted` с `false` на `true`. Для повторных опросов храните состояние по ID, виду, ключу и началу периода `windowStart`. После сброса или добавления трафика учитывайте возврат к `false`.
- `accessNow` учитывает состояние подписки и хоста до проверки квот. Для тега достаточно одного подходящего хоста. Проверяйте `paused` и `exhausted` отдельно для хоста и каждого его тега. Приостановка не означает исчерпания.

Example fragment for one shared quota with two participating hosts. The actual list also includes individual host scopes.

```json
{
  "kind": "TAG",
  "key": "WHITE",
  "name": "WHITE",
  "hostUuids": ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
  "accessNow": true,
  "paused": false,
  "unlimited": false,
  "windowStart": "2026-12-01",
  "baseLimitBytes": "107374182400",
  "bonusBytes": "0",
  "usedBytes": "107374182400",
  "limitBytes": "107374182400",
  "remainingBytes": "0",
  "exhausted": true
}
```

Use `limits:user-usage` for a single subscriber snapshot. Pass exactly one positive signed 64-bit decimal `userId`. Invalid queries return 400, an unknown subscriber returns 404 and a known subscriber without entitled hosts receives `limits: []`. The response is not cacheable. Byte counters are decimal strings. The effective `limitBytes` includes applicable bonuses. Zero means no ceiling and returns `remainingBytes: null`. The `unlimited` flag identifies a personal override. Usage includes applicable multipliers and resets. A tag appears once for opted-in hosts. Never sum overlapping host, tag and account counters. The subscription can stay active while a scope is exhausted. Check pauses independently of exhaustion. For historical raw traffic use `GET /api/limits/usage-history`.

## Personal and bulk unlimited quota

`POST /api/limits/unlimited` needs scope `limits:unlimited` and resource access to `limits`. Set `kind` to `HOST` or `TAG`; `key` is a host UUID or tag. `selection` supports `SELECTED` (1–500 positive signed-64-bit user ID strings), `ALL` (all current entitled recipients), or `SQUAD` (`squadType` INTERNAL/EXTERNAL and `squadUuid`). Search and pagination do not constrain ALL or SQUAD. Every selected user must be entitled to that scope.

For one user, use SELECTED with exactly one ID:

```json
{
  "kind": "TAG",
  "key": "Premium",
  "selection": { "type": "SELECTED", "userIds": ["123"] },
  "enabled": true,
  "requestId": "f13d9d94-7db6-4dbb-901b-31cd8aef427e"
}
```

For all entitled recipients, replace selection with `{"type":"ALL"}`. For a squad, use `{"type":"SQUAD","squadType":"INTERNAL","squadUuid":"UUID"}`. Set enabled=false to revoke the exemption. Each new action needs a fresh UUID requestId; a retry must retain the same body and requestId. A changed body with the same requestId returns 409.

The exemption persists until revoked and only affects the selected scope. It does not override expired/disabled users, other host/tag quotas or other access restrictions. Check `saved`, `affectedUsers`, `replayed` and `enforcement` in the response; saving a policy is not proof that a disconnected node has applied it. Our custom core is required for enforcement.

## Operations

| Method | Path | Function | Access | Scope | Resource |
|---|---|---|---|---|---|
| GET | `/api/passkeys/registration/options` | Get registration options for passkey | admin | `—` | `—` |
| POST | `/api/passkeys/registration/verify` | Verify registration for passkey | admin | `—` | `—` |
| GET | `/api/passkeys` | Get passkeys | admin | `—` | `—` |
| PATCH | `/api/passkeys` | Update passkey | admin | `—` | `—` |
| DELETE | `/api/passkeys` | Delete a passkey by ID | admin | `—` | `—` |
| POST | `/api/auth/login` | Login as superadmin | public | `—` | `—` |
| POST | `/api/auth/register` | Register as superadmin | public | `—` | `—` |
| GET | `/api/auth/status` | Get the status of the authentication | public | `—` | `—` |
| POST | `/api/auth/oauth2/authorize` | Initiate OAuth2 authorization | public | `—` | `—` |
| POST | `/api/auth/oauth2/callback` | Callback from OAuth2 | public | `—` | `—` |
| GET | `/api/auth/passkey/authentication/options` | Get the authentication options for passkey | public | `—` | `—` |
| POST | `/api/auth/passkey/authentication/verify` | Verify the authentication for passkey | public | `—` | `—` |
| GET | `/api/subscription-page-configs/tags` | Get tags of Subpage Configs | api-token | `subscription-page-configs:list-tags` | `subscription-page-configs` |
| PATCH | `/api/subscription-page-configs/tags` | Set tags of Subpage Config | api-token | `subscription-page-configs:set-tags` | `subscription-page-configs` |
| GET | `/api/subscription-page-configs` | Get all subscription page configs | api-token | `subscription-page-configs:list` | `subscription-page-configs` |
| POST | `/api/subscription-page-configs` | Create subscription page config | api-token | `subscription-page-configs:create` | `subscription-page-configs` |
| PATCH | `/api/subscription-page-configs` | Update subscription page config | api-token | `subscription-page-configs:update` | `subscription-page-configs` |
| GET | `/api/subscription-page-configs/{uuid}` | Get subscription page config by uuid | api-token | `subscription-page-configs:get` | `subscription-page-configs` |
| DELETE | `/api/subscription-page-configs/{uuid}` | Delete subscription page config | api-token | `subscription-page-configs:delete` | `subscription-page-configs` |
| POST | `/api/subscription-page-configs/actions/reorder` | Reorder subscription page configs | api-token | `subscription-page-configs:reorder` | `subscription-page-configs` |
| POST | `/api/subscription-page-configs/actions/clone` | Clone subscription page config | api-token | `subscription-page-configs:clone` | `subscription-page-configs` |
| POST | `/api/subscription-domains/{uuid}/credentials` | Get private CDN origin credentials | api-token | `subscription-domains:credentials` | `subscription-domains` |
| GET | `/api/subscription-domains` | List subscription domains | api-token | `subscription-domains:list` | `subscription-domains` |
| POST | `/api/subscription-domains` | Register a subscription domain | api-token | `subscription-domains:create` | `subscription-domains` |
| GET | `/api/subscription-domains/{uuid}` | Get a subscription domain by UUID | api-token | `subscription-domains:get` | `subscription-domains` |
| PATCH | `/api/subscription-domains/{uuid}` | Update a subscription domain | api-token | `subscription-domains:update` | `subscription-domains` |
| DELETE | `/api/subscription-domains/{uuid}` | Delete a subscription domain with optional user reassignment | api-token | `subscription-domains:delete` | `subscription-domains` |
| GET | `/api/users/{userId}/subscription-links` | Get user subscription links for the primary domain and its CDNs | api-token | `users:subscription-links` | `users` |
| GET | `/api/users/{userId}/subscription-links/primary` | Get only the user primary subscription domain link | api-token | `users:subscription-links-primary` | `users` |
| GET | `/api/users/{userId}/subscription-links/cdn` | Get only the user CDN subscription domain links | api-token | `users:subscription-links-cdn` | `users` |
| GET | `/api/users` | Get all users using offset-based pagination | api-token | `users:list` | `users` |
| POST | `/api/users` | Create a new user | api-token | `users:create` | `users` |
| PATCH | `/api/users` | Update a user | api-token | `users:update` | `users` |
| GET | `/api/users/{userId}` | Get user by ID | api-token | `users:by-id` | `users` |
| DELETE | `/api/users/{userId}` | Delete user | api-token | `users:delete` | `users` |
| GET | `/api/users/stream` | Get all users using cursor-based (keyset) pagination with filtering options | api-token | `users:stream` | `users` |
| GET | `/api/users/tags` | Get users tags | api-token | `users:list-tags` | `users` |
| GET | `/api/users/{userId}/accessible-nodes` | Get user accessible nodes | api-token | `users:accessible-nodes` | `users` |
| GET | `/api/users/{userId}/subscription-request-history` | Get user subscription request history, recent 24 records | api-token | `users:subscription-request-history` | `users` |
| GET | `/api/users/by-short-uuid/{shortUuid}` | Get user by Short UUID | api-token | `users:by-short-uuid` | `users` |
| GET | `/api/users/by-username/{username}` | Get user by username | api-token | `users:by-username` | `users` |
| POST | `/api/users/{userId}/actions/revoke` | Revoke user subscription | api-token | `users:revoke-subscription` | `users` |
| POST | `/api/users/{userId}/actions/disable` | Disable user | api-token | `users:disable` | `users` |
| POST | `/api/users/{userId}/actions/enable` | Enable user | api-token | `users:enable` | `users` |
| POST | `/api/users/{userId}/actions/reset-traffic` | Reset user traffic | api-token | `users:reset-traffic` | `users` |
| POST | `/api/users/{userId}/actions/extend` | Extend user expiration date | api-token | `users:extend` | `users` |
| POST | `/api/users/resolve` | Resolve a user | api-token | `users:resolve` | `users` |
| POST | `/api/users/bulk/delete-by-status` | Bulk delete users by status | api-token | `users:bulk-delete-by-status` | `users` |
| POST | `/api/users/bulk/delete` | Bulk delete users by User IDs | api-token | `users:bulk-delete` | `users` |
| POST | `/api/users/bulk/revoke-subscription` | Revoke users subscription by User IDs | api-token | `users:bulk-revoke-subscription` | `users` |
| POST | `/api/users/bulk/reset-traffic` | Bulk reset traffic users by User IDs | api-token | `users:bulk-reset-traffic` | `users` |
| POST | `/api/users/bulk/update` | Bulk update users by User IDs | api-token | `users:bulk-update-users` | `users` |
| POST | `/api/users/bulk/update-squads` | Bulk update users internal squads by User IDs | api-token | `users:bulk-update-squads` | `users` |
| POST | `/api/users/bulk/extend-expiration-date` | Extend expiration date for specified users by days | api-token | `users:bulk-extend-expiration-date` | `users` |
| POST | `/api/users/bulk/all/update` | Bulk update all users | api-token | `users:bulk-all-update-users` | `users` |
| POST | `/api/users/bulk/all/reset-traffic` | Reset user used traffic for all users | api-token | `users:bulk-all-reset-traffic` | `users` |
| POST | `/api/users/bulk/all/extend-expiration-date` | Extend expiration date for all users by days | api-token | `users:bulk-all-extend-expiration-date` | `users` |
| GET | `/api/hwid/devices/registration/{userId}` | Get new device registration policy | api-token | `hwid-user-devices:registration-get` | `hwid-user-devices` |
| PATCH | `/api/hwid/devices/registration/{userId}` | Allow or deny new device registration without changing the device limit | api-token | `hwid-user-devices:registration-update` | `hwid-user-devices` |
| GET | `/api/hwid/devices` | Get HWID devices | api-token | `hwid-user-devices:list` | `hwid-user-devices` |
| POST | `/api/hwid/devices` | Create a user HWID device | api-token | `hwid-user-devices:create` | `hwid-user-devices` |
| POST | `/api/hwid/devices/delete` | Delete a user HWID device | api-token | `hwid-user-devices:delete` | `hwid-user-devices` |
| POST | `/api/hwid/devices/delete-all` | Delete all unblocked user HWID devices (blocked devices are retained) | api-token | `hwid-user-devices:delete-all` | `hwid-user-devices` |
| POST | `/api/hwid/devices/block` | Block a user HWID device | api-token | `hwid-user-devices:block` | `hwid-user-devices` |
| POST | `/api/hwid/devices/unblock` | Unblock a user HWID device | api-token | `hwid-user-devices:unblock` | `hwid-user-devices` |
| GET | `/api/hwid/devices/stats` | Get HWID devices stats | api-token | `hwid-user-devices:stats` | `hwid-user-devices` |
| GET | `/api/hwid/devices/top-users` | Get top users by HWID devices | api-token | `hwid-user-devices:top-users` | `hwid-user-devices` |
| GET | `/api/hwid/devices/{userId}` | Get user HWID devices | api-token | `hwid-user-devices:list-by-user` | `hwid-user-devices` |
| GET | `/api/nodes/{uuid}/runtime` | Get node disk, CPU, memory, network, health and Xray runtime | api-token | `nodes:runtime` | `nodes` |
| GET | `/api/nodes/health/{uuid}/xray-logs` | Get node Xray logs | api-token | `nodes:xray-logs` | `nodes` |
| GET | `/api/nodes/health/{uuid}` | Get node health log | api-token | `nodes:health-log-list` | `nodes` |
| GET | `/api/nodes/tags` | Get nodes tags | api-token | `nodes:list-tags` | `nodes` |
| GET | `/api/nodes` | Get nodes | api-token | `nodes:list` | `nodes` |
| POST | `/api/nodes` | Create a new node | api-token | `nodes:create` | `nodes` |
| PATCH | `/api/nodes` | Update node | api-token | `nodes:update` | `nodes` |
| GET | `/api/nodes/{uuid}` | Get node by UUID | api-token | `nodes:get` | `nodes` |
| DELETE | `/api/nodes/{uuid}` | Delete a node | api-token | `nodes:delete` | `nodes` |
| POST | `/api/nodes/{uuid}/actions/enable` | Enable a node | api-token | `nodes:enable` | `nodes` |
| POST | `/api/nodes/{uuid}/actions/disable` | Disable a node | api-token | `nodes:disable` | `nodes` |
| POST | `/api/nodes/{uuid}/actions/restart` | Restart node | api-token | `nodes:restart` | `nodes` |
| POST | `/api/nodes/{uuid}/actions/reset-traffic` | Reset Node Traffic | api-token | `nodes:reset-traffic` | `nodes` |
| POST | `/api/nodes/actions/restart-all` | Restart all nodes | api-token | `nodes:restart-all` | `nodes` |
| POST | `/api/nodes/actions/reorder` | Reorder nodes | api-token | `nodes:reorder` | `nodes` |
| POST | `/api/nodes/bulk-actions/profile-modification` | Modify Inbounds & Profile for many nodes | api-token | `nodes:bulk-profile-modification` | `nodes` |
| POST | `/api/nodes/bulk-actions` | Perform actions for many nodes | api-token | `nodes:bulk-actions` | `nodes` |
| POST | `/api/nodes/bulk-actions/update` | Update many nodes | api-token | `nodes:bulk-update` | `nodes` |
| POST | `/api/nodes/{uuid}/actions/rescan-ips` | Rescan assigned IPv4 and IPv6 addresses | api-token | `nodes:rescan-ips` | `nodes` |
| GET | `/api/sub/{shortUuid}/info` | Get Subscription Info by Short UUID | public | `—` | `—` |
| GET | `/api/sub/{shortUuid}` | SubscriptionController_getSubscription | public | `—` | `—` |
| GET | `/api/sub/{shortUuid}/{clientType}` | SubscriptionController_getSubscriptionByClientType | public | `—` | `—` |
| GET | `/api/sub/{shortUuid}/device/{token}` | SubscriptionController_getPersonalSubscription | public | `—` | `—` |
| GET | `/api/subscriptions` | Get all subscriptions | api-token | `subscriptions:list` | `subscriptions` |
| GET | `/api/subscriptions/by-username/{username}` | Get subscription by username | api-token | `subscriptions:by-username` | `subscriptions` |
| GET | `/api/subscriptions/by-short-uuid/{shortUuid}` | Get subscription by short uuid (protected route) | api-token | `subscriptions:by-short-uuid-protected` | `subscriptions` |
| GET | `/api/subscriptions/by-id/{userId}` | Get subscription by User ID | api-token | `subscriptions:by-id` | `subscriptions` |
| GET | `/api/subscriptions/by-short-uuid/{shortUuid}/raw` | Get Raw Subscription by Short UUID | api-token | `subscriptions:raw` | `subscriptions` |
| GET | `/api/subscriptions/subpage-config/{shortUuid}` | Get Subpage Config by Short UUID | api-token | `subscriptions:subpage-config` | `subscriptions` |
| GET | `/api/subscriptions/connection-keys/{userId}` | Get connection keys (base64 format) by user id | api-token | `subscriptions:connection-keys` | `subscriptions` |
| GET | `/api/subscription-templates/tags` | Get tags of Subscription Templates | api-token | `subscription-template:list-tags` | `subscription-template` |
| PATCH | `/api/subscription-templates/tags` | Set tags of Subscription Template | api-token | `subscription-template:set-tags` | `subscription-template` |
| GET | `/api/subscription-templates` | Get all subscription templates (wihout content) | api-token | `subscription-template:list` | `subscription-template` |
| POST | `/api/subscription-templates` | Create subscription template | api-token | `subscription-template:create` | `subscription-template` |
| PATCH | `/api/subscription-templates` | Update subscription template | api-token | `subscription-template:update` | `subscription-template` |
| GET | `/api/subscription-templates/{uuid}/revisions` | Get the latest 30 saved subscription template revisions | api-token | `subscription-template:get-revisions` | `subscription-template` |
| GET | `/api/subscription-templates/{uuid}` | Get subscription template by uuid | api-token | `subscription-template:get` | `subscription-template` |
| DELETE | `/api/subscription-templates/{uuid}` | Delete subscription template | api-token | `subscription-template:delete` | `subscription-template` |
| POST | `/api/subscription-templates/actions/reorder` | Reorder subscription templates | api-token | `subscription-template:reorder` | `subscription-template` |
| PATCH | `/api/tokens/{uuid}` | Update API token name and permissions | admin | `—` | `—` |
| DELETE | `/api/tokens/{uuid}` | Delete API token | admin | `—` | `—` |
| GET | `/api/tokens` | Get all API tokens | admin | `—` | `—` |
| POST | `/api/tokens` | Create a new API token | admin | `—` | `—` |
| GET | `/api/tokens/scopes` | Get available API token scopes | admin | `—` | `—` |
| GET | `/api/config-profiles/tags` | Get tags of Config Profiles | api-token | `config-profiles:list-tags` | `config-profiles` |
| PATCH | `/api/config-profiles/tags` | Set tags of Config Profile | api-token | `config-profiles:set-tags` | `config-profiles` |
| GET | `/api/config-profiles` | Get config profiles | api-token | `config-profiles:list` | `config-profiles` |
| POST | `/api/config-profiles` | Create config profile | api-token | `config-profiles:create` | `config-profiles` |
| PATCH | `/api/config-profiles` | Update Core Config in specific config profile | api-token | `config-profiles:update` | `config-profiles` |
| GET | `/api/config-profiles/inbounds` | Get all inbounds from all config profiles | api-token | `config-profiles:list-inbounds` | `config-profiles` |
| GET | `/api/config-profiles/{uuid}/inbounds` | Get inbounds by profile uuid | api-token | `config-profiles:list-profile-inbounds` | `config-profiles` |
| GET | `/api/config-profiles/{uuid}` | Get config profile by uuid | api-token | `config-profiles:get` | `config-profiles` |
| DELETE | `/api/config-profiles/{uuid}` | Delete config profile | api-token | `config-profiles:delete` | `config-profiles` |
| GET | `/api/config-profiles/{uuid}/computed-config` | Get computed config profile by uuid | api-token | `config-profiles:get-computed` | `config-profiles` |
| POST | `/api/config-profiles/actions/reorder` | Reorder config profiles | api-token | `config-profiles:reorder` | `config-profiles` |
| GET | `/api/snippets` | Get snippets | api-token | `snippets:list` | `snippets` |
| POST | `/api/snippets` | Create snippet | api-token | `snippets:create` | `snippets` |
| PATCH | `/api/snippets` | Update snippet | api-token | `snippets:update` | `snippets` |
| DELETE | `/api/snippets` | Delete snippet | api-token | `snippets:delete` | `snippets` |
| POST | `/api/snippets/actions/sync` | Sync snippet to affected config profiles | api-token | `snippets:sync` | `snippets` |
| GET | `/api/internal-squads/tags` | Get tags of Internal Squads | api-token | `internal-squads:list-tags` | `internal-squads` |
| PATCH | `/api/internal-squads/tags` | Set tags of Internal Squad | api-token | `internal-squads:set-tags` | `internal-squads` |
| GET | `/api/internal-squads` | Get all internal squads | api-token | `internal-squads:list` | `internal-squads` |
| POST | `/api/internal-squads` | Create internal squad | api-token | `internal-squads:create` | `internal-squads` |
| PATCH | `/api/internal-squads` | Update internal squad | api-token | `internal-squads:update` | `internal-squads` |
| GET | `/api/internal-squads/{uuid}` | Get internal squad by uuid | api-token | `internal-squads:get` | `internal-squads` |
| DELETE | `/api/internal-squads/{uuid}` | Delete internal squad | api-token | `internal-squads:delete` | `internal-squads` |
| GET | `/api/internal-squads/{uuid}/accessible-nodes` | Get internal squad accessible nodes | api-token | `internal-squads:accessible-nodes` | `internal-squads` |
| GET | `/api/internal-squads/{uuid}/usage` | Get internal squad users traffic usage for a period | api-token | `internal-squads:internal-squad-usage` | `internal-squads` |
| POST | `/api/internal-squads/{uuid}/bulk-actions/add-users` | Add all users to internal squad | api-token | `internal-squads:add-users` | `internal-squads` |
| DELETE | `/api/internal-squads/{uuid}/bulk-actions/remove-users` | Delete users from internal squad | api-token | `internal-squads:remove-users` | `internal-squads` |
| POST | `/api/internal-squads/actions/reorder` | Reorder internal squads | api-token | `internal-squads:reorder` | `internal-squads` |
| POST | `/api/internal-squads/{uuid}/bulk-actions/add-many-users` | Add many users to internal squad | api-token | `internal-squads:add-many-users` | `internal-squads` |
| DELETE | `/api/internal-squads/{uuid}/bulk-actions/remove-many-users` | Delete many users from internal squad | api-token | `internal-squads:remove-many-users` | `internal-squads` |
| GET | `/api/bandwidth-stats/internal-squads/{uuid}/usage` | Get internal squad users traffic usage for a period | api-token | `bandwidth-stats:internal-squad-usage` | `bandwidth-stats` |
| GET | `/api/bandwidth-stats/internal-squads/{squadUuid}/users/{userId}/usage` | Get a single user daily traffic usage on the internal squad nodes for a period | api-token | `bandwidth-stats:internal-squad-user-usage` | `bandwidth-stats` |
| GET | `/api/external-squads/tags` | Get tags of External Squads | api-token | `external-squads:list-tags` | `external-squads` |
| PATCH | `/api/external-squads/tags` | Set tags of External Squad | api-token | `external-squads:set-tags` | `external-squads` |
| GET | `/api/external-squads` | Get all external squads | api-token | `external-squads:list` | `external-squads` |
| POST | `/api/external-squads` | Create external squad | api-token | `external-squads:create` | `external-squads` |
| PATCH | `/api/external-squads` | Update external squad | api-token | `external-squads:update` | `external-squads` |
| GET | `/api/external-squads/{uuid}` | Get external squad by uuid | api-token | `external-squads:get` | `external-squads` |
| DELETE | `/api/external-squads/{uuid}` | Delete external squad | api-token | `external-squads:delete` | `external-squads` |
| POST | `/api/external-squads/{uuid}/bulk-actions/add-users` | Add all users to external squad | api-token | `external-squads:add-users` | `external-squads` |
| DELETE | `/api/external-squads/{uuid}/bulk-actions/remove-users` | Delete users from external squad | api-token | `external-squads:remove-users` | `external-squads` |
| POST | `/api/external-squads/actions/reorder` | Reorder external squads | api-token | `external-squads:reorder` | `external-squads` |
| GET | `/api/keygen` | Get SECRET_KEY for Remnawave Node | api-token | `keygen:get` | `keygen` |
| GET | `/api/node-plugins/torrent-blocker` | Get Torrent Blocker Reports | api-token | `node-plugins:torrent-blocker-reports` | `node-plugins` |
| GET | `/api/node-plugins/torrent-blocker/stats` | Get Torrent Blocker Reports Stats | api-token | `node-plugins:torrent-blocker-stats` | `node-plugins` |
| DELETE | `/api/node-plugins/torrent-blocker/truncate` | Truncate Torrent Blocker Reports | api-token | `node-plugins:truncate` | `node-plugins` |
| GET | `/api/node-plugins/tags` | Get tags of Node Plugins | api-token | `node-plugins:list-tags` | `node-plugins` |
| PATCH | `/api/node-plugins/tags` | Set tags of Node Plugin | api-token | `node-plugins:set-tags` | `node-plugins` |
| GET | `/api/node-plugins/shared-lists` | Get Shared Lists (Preview) | api-token | `node-plugins:shared-lists-list` | `node-plugins` |
| POST | `/api/node-plugins/shared-lists` | Create Shared List | api-token | `node-plugins:shared-lists-create` | `node-plugins` |
| PATCH | `/api/node-plugins/shared-lists` | Update Shared List | api-token | `node-plugins:shared-lists-update` | `node-plugins` |
| DELETE | `/api/node-plugins/shared-lists` | Delete Shared List by name | api-token | `node-plugins:shared-lists-delete` | `node-plugins` |
| GET | `/api/node-plugins/shared-lists/by-name` | Get Shared List by name | api-token | `node-plugins:shared-lists-get` | `node-plugins` |
| POST | `/api/node-plugins/shared-lists/actions/sync` | Sync Shared List to nodes | api-token | `node-plugins:shared-lists-sync` | `node-plugins` |
| GET | `/api/node-plugins` | Get all Node Plugins | api-token | `node-plugins:list` | `node-plugins` |
| POST | `/api/node-plugins` | Create Node Plugin | api-token | `node-plugins:create` | `node-plugins` |
| PATCH | `/api/node-plugins` | Update Node Plugin | api-token | `node-plugins:update` | `node-plugins` |
| GET | `/api/node-plugins/{uuid}` | Get Node Plugin by uuid | api-token | `node-plugins:get` | `node-plugins` |
| DELETE | `/api/node-plugins/{uuid}` | Delete Node Plugin | api-token | `node-plugins:delete` | `node-plugins` |
| POST | `/api/node-plugins/actions/reorder` | Reorder Node Plugins | api-token | `node-plugins:reorder` | `node-plugins` |
| POST | `/api/node-plugins/actions/clone` | Clone Node Plugin | api-token | `node-plugins:clone` | `node-plugins` |
| POST | `/api/node-plugins/actions/sync` | Sync Node Plugin to nodes | api-token | `node-plugins:sync` | `node-plugins` |
| POST | `/api/node-plugins/executor` | Execute command on node plugins | api-token | `node-plugins:executor` | `node-plugins` |
| GET | `/api/node-integrations` | Get all Node Integrations | api-token | `node-integrations:list` | `node-integrations` |
| POST | `/api/node-integrations` | Create Node Integration | api-token | `node-integrations:create` | `node-integrations` |
| PATCH | `/api/node-integrations` | Update Node Integration | api-token | `node-integrations:update` | `node-integrations` |
| GET | `/api/node-integrations/{uuid}` | Get Node Integration by uuid | api-token | `node-integrations:get` | `node-integrations` |
| DELETE | `/api/node-integrations/{uuid}` | Delete Node Integration | api-token | `node-integrations:delete` | `node-integrations` |
| GET | `/api/limits` | List host and tag limit scopes | api-token | `limits:list` | `limits` |
| GET | `/api/limits/targets` | List squads for limit actions | api-token | `limits:targets` | `limits` |
| GET | `/api/limits/users` | List users and usage in a limit scope | api-token | `limits:users` | `limits` |
| GET | `/api/limits/user-usage` | Get subscriber traffic and host and tag quotas | api-token | `limits:user-usage` | `limits` |
| GET | `/api/limits/usage-history` | Get daily user traffic in a limit scope | api-token | `limits:usage-history` | `limits` |
| POST | `/api/limits/selection-state` | Inspect recipients and pause state | api-token | `limits:selection-state` | `limits` |
| POST | `/api/limits/actions` | Grant, reset, pause or resume traffic | api-token | `limits:actions` | `limits` |
| POST | `/api/limits/unlimited` | Grant or revoke personal unlimited quota | api-token | `limits:unlimited` | `limits` |
| GET | `/api/hosts/tags` | Get tags of hosts | api-token | `hosts:list-tags` | `hosts` |
| GET | `/api/hosts` | Get hosts | api-token | `hosts:list` | `hosts` |
| POST | `/api/hosts` | Create a new host | api-token | `hosts:create` | `hosts` |
| PATCH | `/api/hosts` | Update a host | api-token | `hosts:update` | `hosts` |
| GET | `/api/hosts/{uuid}` | Get a host by UUID | api-token | `hosts:get` | `hosts` |
| DELETE | `/api/hosts/{uuid}` | Delete a host by UUID | api-token | `hosts:delete` | `hosts` |
| POST | `/api/hosts/actions/clone` | Clone host | api-token | `hosts:clone` | `hosts` |
| POST | `/api/hosts/actions/reorder` | Reorder hosts | api-token | `hosts:reorder` | `hosts` |
| POST | `/api/hosts/bulk/delete` | Delete hosts by UUIDs | api-token | `hosts:bulk-delete` | `hosts` |
| POST | `/api/hosts/bulk/disable` | Disable hosts by UUIDs | api-token | `hosts:bulk-disable` | `hosts` |
| POST | `/api/hosts/bulk/enable` | Enable hosts by UUIDs | api-token | `hosts:bulk-enable` | `hosts` |
| PATCH | `/api/hosts/bulk/update` | Update many hosts | api-token | `hosts:bulk-update` | `hosts` |
| POST | `/api/bandwidth-stats/nodes/usage` | Get users exceeding a traffic threshold on the given nodes for a period | api-token | `bandwidth-stats:node-usage` | `bandwidth-stats` |
| GET | `/api/bandwidth-stats/nodes/{uuid}/users` | Get Node Users Usage by Node UUID | api-token | `bandwidth-stats:node-users-usage` | `bandwidth-stats` |
| POST | `/api/bandwidth-stats/nodes/users` | Get Nodes Users Usage by Nodes UUIDs | api-token | `bandwidth-stats:nodes-users-usage` | `bandwidth-stats` |
| GET | `/api/bandwidth-stats/users/{userId}` | Get User Usage by Range | api-token | `bandwidth-stats:user-usage` | `bandwidth-stats` |
| GET | `/api/bandwidth-stats/nodes` | Get Nodes Usage by Range | api-token | `bandwidth-stats:nodes-usage` | `bandwidth-stats` |
| GET | `/api/infra-billing/providers` | Get all infra providers | api-token | `infra-billing:list-providers` | `infra-billing` |
| POST | `/api/infra-billing/providers` | Create infra provider | api-token | `infra-billing:create-provider` | `infra-billing` |
| PATCH | `/api/infra-billing/providers` | Update infra provider | api-token | `infra-billing:update-provider` | `infra-billing` |
| GET | `/api/infra-billing/providers/{uuid}` | Get infra provider by uuid | api-token | `infra-billing:get-provider` | `infra-billing` |
| DELETE | `/api/infra-billing/providers/{uuid}` | Delete infra provider by uuid | api-token | `infra-billing:delete-provider` | `infra-billing` |
| GET | `/api/infra-billing/history` | Get infra billing history | api-token | `infra-billing:list-bill-records` | `infra-billing` |
| POST | `/api/infra-billing/history` | Create infra billing history | api-token | `infra-billing:create-bill-record` | `infra-billing` |
| DELETE | `/api/infra-billing/history/{uuid}` | Delete infra billing history | api-token | `infra-billing:delete-bill-record` | `infra-billing` |
| GET | `/api/infra-billing/nodes` | Get infra billing nodes | api-token | `infra-billing:list-billing-nodes` | `infra-billing` |
| POST | `/api/infra-billing/nodes` | Create infra billing node | api-token | `infra-billing:create-billing-node` | `infra-billing` |
| PATCH | `/api/infra-billing/nodes` | Update infra billing nodes | api-token | `infra-billing:update-billing-node` | `infra-billing` |
| DELETE | `/api/infra-billing/nodes/{uuid}` | Delete infra billing node | api-token | `infra-billing:delete-billing-node` | `infra-billing` |
| GET | `/api/subscription-request-history` | Get all subscription request history | api-token | `subscription-request-history:list` | `subscription-request-history` |
| GET | `/api/subscription-request-history/stats` | Get subscription request history stats | api-token | `subscription-request-history:stats` | `subscription-request-history` |
| GET | `/api/system/metadata` | Get Remnawave Information | api-token | `system:metadata` | `system` |
| GET | `/api/system/configuration` | Get Remnawave Configuration | api-token | `system:configuration` | `system` |
| GET | `/api/system/stats` | Get Stats | api-token | `system:stats` | `system` |
| GET | `/api/system/stats/bandwidth` | Get Bandwidth Stats | api-token | `system:bandwidth-stats` | `system` |
| GET | `/api/system/stats/nodes` | Get Nodes Statistics | api-token | `system:nodes-statistics` | `system` |
| GET | `/api/system/health` | Get Remnawave Health | api-token | `system:remnawave-health` | `system` |
| GET | `/api/system/nodes/metrics` | Get Nodes Metrics | api-token | `system:nodes-metrics` | `system` |
| GET | `/api/system/tools/x25519/generate` | Generate 30 X25519 keypairs | api-token | `system:generate-x25519` | `system` |
| POST | `/api/system/testers/srr-matcher` | Test SRR Matcher | api-token | `system:test-srr-matcher` | `system` |
| GET | `/api/system/stats/recap` | Get Recap | api-token | `system:recap` | `system` |
| GET | `/api/system/stats/digest` | Get Stats Digest | api-token | `system:digest` | `system` |
| GET | `/api/system/stats/http` | Get HTTP Stats | api-token | `system:http` | `system` |
| GET | `/api/subscription-settings` | Get subscription settings | api-token | `subscription-settings:get` | `subscription-settings` |
| PATCH | `/api/subscription-settings` | Update subscription settings | api-token | `subscription-settings:update` | `subscription-settings` |
| POST | `/api/connections/by-user/{userId}` | Request Connections for User | api-token | `connections:by-user` | `connections` |
| GET | `/api/connections/by-user/{jobId}` | Get Connections for User by Job ID | api-token | `connections:by-user-result` | `connections` |
| POST | `/api/connections/drop` | Drop Connections for Users or IPs | api-token | `connections:drop` | `connections` |
| POST | `/api/connections/by-node/{nodeUuid}` | Request Connections for Node | api-token | `connections:by-node` | `connections` |
| GET | `/api/connections/by-node/{jobId}` | Get Connections for Node by Job ID | api-token | `connections:by-node-result` | `connections` |
| POST | `/api/connections/geocheck/{nodeUuid}` | Request Geocheck for Node | api-token | `connections:geocheck` | `connections` |
| GET | `/api/connections/geocheck/{jobId}` | Get Geocheck for Node by Job ID | api-token | `connections:geocheck-result` | `connections` |
| GET | `/api/metadata/user/{userId}` | Get user metadata | api-token | `metadata:get-user` | `metadata` |
| PUT | `/api/metadata/user/{userId}` | Update or create User Metadata | api-token | `metadata:upsert-user` | `metadata` |
| GET | `/api/metadata/node/{uuid}` | Get node metadata | api-token | `metadata:get-node` | `metadata` |
| PUT | `/api/metadata/node/{uuid}` | Update or create Node Metadata | api-token | `metadata:upsert-node` | `metadata` |

Запись подключений и выгрузка пользователей с подписками: [руководство](SESSIONS-RECORDING.md).

## Scheduled freezing / Заморозка по расписанию

`PATCH /api/users` uses the existing user-update permission. New freezes require `status: "FROZEN"` and `frozenUntil`, an ISO 8601 date and time with an explicit UTC offset, for example `2030-01-01T12:00:00Z`. The same field is available when creating users and in both bulk-update formats. User responses expose `frozenUntil` as a nullable date. API-token scopes have not been widened: callers still need the corresponding operation grants and read permissions for protected mutation responses.

A saved deadline cannot be changed during the same freeze. Activation clears it; another freeze can then receive a new deadline. Bulk freezing retains the existing deadline of users who are already frozen. Missing or non-future deadlines for a new freeze return A263; attempting to change a saved deadline returns A264. Both errors have operator descriptions in all four interface languages.

The scheduler checks due freezes every five seconds while running. After downtime it catches up, calculating expiry from the scheduled resume time plus the saved lifetime, without gifting the downtime. Zero lifetime resumes as EXPIRED; exhausted quota resumes as LIMITED. Existing frozen rows without a deadline remain frozen until an administrator assigns a future deadline once. They are not silently activated during migration.

Новая заморозка требует `frozenUntil` с датой, временем и часовым поясом. Сохранённый срок нельзя изменить; после активации можно создать новую заморозку. При массовой заморозке уже назначенные сроки сохраняются. A263 означает, что нужен срок в будущем; A264 — что срок уже сохранён и недоступен для изменения. Старые заморозки без срока не активируются самовольно: администратор может назначить дату один раз. Для доставки нового состояния нодам нужна работающая панель и доступное управляющее соединение.

## Subscription content negotiation

With the default response rules, request the browser page with `Accept: text/html`. The wildcard `Accept: */*` also permits configuration responses. A generic curl request can therefore receive Base64. Check the first matching response rule on the panel before changing the subscription page. Keep subscription URLs out of shared logs.

При стандартных правилах для открытия страницы подписки передайте `Accept: text/html`. Заголовок `Accept: */*` допускает выдачу конфигурации, поэтому curl может получить Base64. Формат задаёт первое подходящее правило ответа в панели. Обновление страницы подписки само по себе эти правила не меняет.

## Node activity

The online counter reflects distinct traffic owners in the latest successful usage sample. The panel retains the sample for up to 50 seconds during missed polls. A successful empty sample immediately replaces the count with zero. Session details are queried separately.

Счётчик онлайна показывает число уникальных пользователей с трафиком за последний успешный замер. При пропуске опросов значение хранится до 50 секунд. Успешный пустой замер сразу обнуляет счётчик. Активные IP в карточке запрашиваются отдельно.
