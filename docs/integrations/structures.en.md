# Structure management

## Refresh and evidence

For a regular member, the source binding must match the signed-in account, character ID and owner hash. The corporation permission check still applies. A removed POS may remain in a cached list. A 404 on its detail request schedules a retry with backoff and preserves the previous snapshot's expiry. Authorization errors retain their existing handling.

The worker schedules an hourly refresh. The last complete snapshot remains eligible for reads for up to five minutes beyond the scheduled refresh to cover dispatch and fetch latency. The grant generation, owner, role, current corporation and viewer permission must still match. A transfer or loss of the CEO or Director role during collection defers publication. A Director in a new corporation cannot use that role to read a previous corporation’s snapshot.

The worker briefly waits for the shared 200 ms rate limiter between consecutive calls and checks the budget again on every attempt. River handles longer waits. A failed POS fuel request prevents publication of the whole batch and leaves the previous snapshot and its expiry unchanged. POS fuel estimates use the last validation time of the detail response, including on cache hits.

## Access and scope

The first structure-management slice is read-only. `/structures` and `GET /api/v1/structures/structures` show corporation Upwell structures and POS objects allowed by the signed-in account's current bindings and the `corporation.structure` object permission. Pass `corporation_id` to select one corporation.

The page reads the local `eve_structure_snapshots` table and never calls ESI in a user request. The `corporation_structures` River resource refreshes the snapshot through the authorized ESI character, including Upwell state, services, profile and `fuel_expires` plus POS fuel type IDs and quantities. The response projection batches local SDE names for structure types and POS fuel items and derives POS fuel depletion from the tower type, fuel blocks and high-sec charters, using the same `fuel_expires` field as Upwell structures. Standard tower names without a size suffix are treated as large towers. The estimate is shown only for online POS towers; offline towers do not consume fuel and omit `fuel_expires`. `observed_at` is the last successful sync time and is not real-time game state.

This slice does not implement rentals, billing, contracts, Access List/Profile edits, personal-entry controls, POS passwords, or other game-side writes. Those changes remain in EVE's Structure Browser. Missing authorization, changed corporation affiliation, or an unavailable ESI response is reported instead of being represented as fabricated empty data.

The required ESI scopes are `esi-corporations.read_structures.v1` and `esi-corporations.read_starbases.v1`; site administrators select a current CEO/Director grant as the source, while ordinary members use only their own valid binding. When the corporation list omits a solar-system ID, the worker uses `esi-universe.read_structures.v1` to resolve the structure location before applying local SDE names. Without that scope or structure ACL access, the UI keeps the location unknown rather than guessing.
