# wanluomovies Firestore Security Specification

## Data Invariants
1. **Public Read / Role-Scoped Catalog Write**: Anyone may view `/catalog/{itemId}`. Verified administrators (`isAdmin()`) may create, update, or delete any catalog item (`movie`, `series`, `live-tv`, `music`, `short`) including optional `agentExclusiveUntilMs` and `agentAutoTargets` scheduling fields. Standard signed-in non-anonymous members with an active 2-month music upload pass (`musicUploadExpiresAtMs > request.time.toMillis()`) may ONLY create, update, or delete audio-only `type == 'music'` entries where `uploadedBy == request.auth.uid` and `artist` is provided; they may never create/edit `movie`, `series`, `live-tv`, or `short` items or set `agentExclusiveUntilMs` / `agentAutoTargets`.
2. **PII & Profile Isolation**: `/users/{userId}` documents contain user email and subscription state; reads are strictly limited to the document owner (`request.auth.uid == userId`) or an administrator.
3. **No Self-Assigned Admin Roles**: Standard users creating `/users/{userId}` MUST set `role == 'user'`, `isSubscribed == false`, and `activePlanId == 'none'`. Only admins may alter `role`.
4. **Immutable Ownership & Timestamps**: `uid`, `userId`, and `createdAt` cannot be modified after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Strict UGX Tier Integrity**: `/settings/pricing` is readable by all visitors and writable strictly by verified admins (`isAdmin()`), storing up to 20 validated pass tiers. `/subscriptions/{subId}` documents must carry a valid plan identifier (`isValidId(planId)`), bounded positive `amountUgx` (`> 0` and `<= 500,000,000`), bounded `expiresAtMs` (`<= request.time + 366 days`), and tie `userId` and `userEmail` to `request.auth` (unless written by admin). Similarly, non-admin `/users/{userId}` pass updates bound both `passExpiresAtMs` and `musicUploadExpiresAtMs` to at most 366 days from `request.time`, keep `email` immutable, and forbid initial unlocked movies or active pass expiries on signup.
6. **Verified Email & Non-Anonymous Admin Requirement**: Bootstrapped admin email checks require `request.auth.token.email_verified == true` to prevent email spoofing, while promoted admins registered in `/admins/{uid}` and all standard member actions require non-anonymous authenticated sign-in.
7. **Admin-Only Payment Gateway Registry & Encrypted Secrets**: `/payment_gateways/{gatewayId}` and `/payment_gateway_secrets/{gatewayId}` are strictly readable and writable only by admins (`isAdmin()`). Custom API URLs must use `https://` and encrypted envelopes must strictly use `aes-256-gcm` ciphertext fields.
8. **Admin-Only Navigation, Branding, Theme & Site Content Settings**: `/settings/appearance` is publicly readable and writable strictly by verified admins (`isAdmin()`), bounded to at most 12 validated `navigationItems` with allowlisted icons/action types and `https://` external URLs, validated hex color themes, safe asset URLs, and bounded site copy/sections (`branding`, `theme`, `welcomeAd`, `homeSections`, `footer`, `agentPage`).
9. **Agent Registration PII Isolation, Subscription Gate & Status Integrity**: `/agent_registrations/{registrationId}` contains contact PII (`fullName`, `phone`, `location`, `businessName`, `userEmail`). Only the submitting owner or an admin may read a registration (`get`/`list`). Standard signed-in non-anonymous members may only `create` registrations tied to their own `request.auth.uid` with `status == 'pending'` after activating an Agent subscription (`isSubscribed == true`, `activePlanId` or `activePlanLabel` matching `agent`, and unexpired `passExpiresAtMs`). Only verified admins may `update` (`status`, `updatedAt`) or `delete` agent registrations.

## The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Catalog Write**: `create /catalog/hacked` with `auth == null`.
2. **Non-Admin Non-Music Catalog Edit**: `update /catalog/hard-target` (`type: 'movie'`) as standard verified user.
3. **Unpaid User Song Upload**: `create /catalog/song-1` (`type: 'music'`) as standard user without an active 2-month `musicUploadExpiresAtMs` pass.
4. **Music Uploader Movie Escalation**: `create /catalog/movie-hack` (`type: 'movie'`) by a user who only holds an active `music-upload` pass.
5. **Self-Privilege Escalation on Registration**: `create /users/uid1` with `role: "admin"` or pre-seeded `passExpiresAtMs > 0` by non-admin user.
6. **Role Mutation Shadow Update**: `update /users/uid1` adding `role: "admin"`, changing `email`, or setting `passExpiresAtMs` beyond 366 days.
7. **Email Spoofing Attack**: `read /admins/uid1` with either bootstrapped admin email and `email_verified: false`. Both bootstrapped admin emails require verified Firebase email claims.
8. **Cross-User PII Read**: `get /users/uid2` authenticated as `uid1` (non-admin).
9. **Blanket User List Scraping**: `list /users` as standard non-admin user.
10. **Invalid Document ID Poisoning**: `create /catalog/bad$id!!` or 200-char ID.
11. **Spoofed Subscription Price or Far-Future Expiry**: `create /subscriptions/sub1` with `planId: "all-movies", amountUgx: -10` or `expiresAtMs: 9999999999999`.
12. **Cross-User Subscription Forgery**: `create /subscriptions/sub2` with `userId: "victimUid"` by attacker.
13. **Backdated Timestamp Spoofing**: `create /subscriptions/sub3` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
14. **Unbounded Array Resource Exhaustion**: `update /users/uid1` with `watchlist` or `unlockedMovies` containing > 200 items or non-string elements.
15. **Non-Admin Payment Gateway Read/Write**: `list /payment_gateways` or `create /payment_gateway_secrets/evil` as non-admin user.
16. **Non-Admin Pricing Manipulation**: `update /settings/pricing` by non-admin user adding or deleting pricing tiers.
17. **Non-Admin Navigation Tampering**: `update /settings/appearance` by non-admin user adding or renaming navigation buttons.
18. **Insecure Navigation External Link**: `update /settings/appearance` with `actionType: 'external-url'` pointing to `javascript:` or non-HTTPS URL.
19. **Cross-User Agent Registration PII Read**: `list /agent_registrations` or `get /agent_registrations/reg-other` by non-owner non-admin user.
20. **Agent Self-Approval & Identity Spoofing**: `create /agent_registrations/reg-1` with `status: 'approved'` or spoofed `userId` by non-admin user, or `update` by non-admin user.
21. **Unsubscribed Agent Registration Creation**: `create /agent_registrations/reg-2` by a non-admin user who does not hold an active Agent subscription.
