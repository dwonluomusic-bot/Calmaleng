# wanluomovies Firestore Security Specification

## Data Invariants
1. **Public Read / Admin Write Catalog**: Anyone may view `/catalog/{itemId}`, while only verified administrators (`isAdmin()`) may create, update, or delete catalog items.
2. **PII & Profile Isolation**: `/users/{userId}` documents contain user email and subscription state; reads are strictly limited to the document owner (`request.auth.uid == userId`) or an administrator.
3. **No Self-Assigned Admin Roles**: Standard users creating `/users/{userId}` MUST set `role == 'user'`, `isSubscribed == false`, and `activePlanId == 'none'`. Only admins may alter `role`.
4. **Immutable Ownership & Timestamps**: `uid`, `userId`, and `createdAt` cannot be modified after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Strict UGX Tier Integrity**: `/subscriptions/{subId}` documents must match valid Uganda UGX plans (`30-mins`: `1000`, `per-movie`: `15000`, `all-movies`: `50000`, plus legacy plans during migration) and tie `userId` to `request.auth.uid` (unless written by admin).
6. **Verified Email Requirement**: Standard authenticated writes and admin email checks require `request.auth.token.email_verified == true`.
7. **Admin-Only Payment Gateway Registry & Encrypted Secrets**: `/payment_gateways/{gatewayId}` and `/payment_gateway_secrets/{gatewayId}` are strictly readable and writable only by admins (`isAdmin()`). Custom API URLs must use `https://` and encrypted envelopes must strictly use `aes-256-gcm` ciphertext fields.

## The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Catalog Write**: `create /catalog/hacked` with `auth == null`.
2. **Non-Admin Catalog Edit**: `update /catalog/hard-target` as standard verified user.
3. **Self-Privilege Escalation on Registration**: `create /users/uid1` with `role: "admin"` by non-admin user.
4. **Role Mutation Shadow Update**: `update /users/uid1` adding `role: "admin"` or ghost field `shadowFlag: true`.
5. **Email Spoofing Attack**: `read /admins/uid1` with either bootstrapped admin email and `email_verified: false`. Both bootstrapped admin emails require verified Firebase email claims.
6. **Cross-User PII Read**: `get /users/uid2` authenticated as `uid1` (non-admin).
7. **Blanket User List Scraping**: `list /users` as standard non-admin user.
8. **Invalid Document ID Poisoning**: `create /catalog/bad$id!!` or 200-char ID.
9. **Spoofed Subscription Price**: `create /subscriptions/sub1` with `planId: "all-movies", amountUgx: 1`.
10. **Cross-User Subscription Forgery**: `create /subscriptions/sub2` with `userId: "victimUid"` by attacker.
11. **Backdated Timestamp Spoofing**: `create /subscriptions/sub3` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
12. **Unbounded Array Resource Exhaustion**: `update /users/uid1` with `watchlist` or `unlockedMovies` containing > 200 items or non-string elements.
13. **Non-Admin Payment Gateway Read/Write**: `list /payment_gateways` or `create /payment_gateway_secrets/evil` as non-admin user.
