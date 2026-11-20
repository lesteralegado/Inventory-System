# 07. Security and Compliance

## 1. Threat assumptions

- Staff devices may be shared (nurse stations, front desk tablets).
- Internet access is generally available but may be unstable.
- The system may hold data about controlled medicines, which are regulated.
- Attackers may attempt credential stuffing, CSRF, SQL injection, and insider misuse (for example, quietly removing stock).

## 2. Application security controls

| Control | Requirement |
|---------|-------------|
| Transport | HTTPS only in all non-local environments. HSTS header with max-age of at least 6 months. |
| Passwords | Minimum 12 characters. Check against a list of common passwords (for example, the top 10,000). Hashed with argon2id. |
| Sessions | Server-side store. Idle timeout 30 min, absolute 8 h. Session ID regenerated on login. |
| Cookies | `httpOnly`, `secure`, `sameSite=lax` for session cookie. |
| CSRF | Double-submit token header on all state-changing requests. |
| Input validation | Zod on every request body and query. Reject unknown fields. |
| SQL | Parameterized queries only (Prisma and tagged template literals). No string concatenation. |
| XSS | React escaping. No `dangerouslySetInnerHTML`. Strict Content-Security-Policy (see below). |
| Headers | Helmet defaults plus CSP: `default-src 'self'`; `img-src 'self' data: blob:`; `connect-src 'self'`. No inline scripts. |
| Rate limiting | Login: 10/min per IP and 5 failed attempts per account before lockout. API: 300/min per user. |
| File uploads | CSV only, max 5 MB, parsed in memory, filename sanitized, stored temporarily for 24 hours. |
| Dependency management | `pnpm audit` in CI; Dependabot or Renovate enabled. |
| Secrets | Environment variables only. Never in the repository. Rotate SESSION_SECRET on suspected compromise. |
| Error handling | Generic messages to clients. Full errors logged server-side with request ID. |
| Logging | Log auth events, approvals, stock changes, and admin actions. Never log passwords, session tokens, or TOTP secrets. |

## 3. Data integrity controls (insider misuse)

- `transactions` and `audit_log` are append-only at the database level (grants and trigger).
- Large adjustments require a second person (FR-ADJ-004 and FR-ADJ-005).
- Every stock-changing action records the user ID and timestamp.
- Monthly report to ADMIN listing all adjustments and disposals (generated from `/reports/adjustments`).
- Users cannot change their own role.

## 4. Privacy (Philippines)

The Data Privacy Act of 2012 (Republic Act No. 10173) and its implementing rules apply to personal information processed by the system.

- **Design principle:** the inventory system must not store patient names, patient identifiers, diagnoses, or medical records. The "destination" and "authorized receiver" fields are free text and must not be used for patient identity. Staff are trained on this in the user guide.
- **Personal information in scope:** staff names, emails, phone numbers, and login records. These are personal information of employees.
- **Obligations to implement:**
  - Privacy notice shown at first login: what is collected, why, and who can access it.
  - Access limited to the roles defined in FR-AUTH-003.
  - Retention: login records kept for 2 years; transaction records kept as required by clinic and tax retention policies (typically at least 10 years for financial records; the clinic should confirm with its accountant). Users are deactivated, not deleted.
  - Right to access and correct own data: users can see and edit their own name and email; ADMIN handles other requests.
  - Breach response: the clinic must notify the National Privacy Commission (NPC) and affected individuals when a breach is likely to cause serious harm, within the timelines set in NPC issuances. The system must log access events to support investigation.
  - Designate a Data Protection Officer for the clinic. Record the name in settings (`dpo_name`, `dpo_email`) and show it on the privacy notice.
- **Data location:** host the database in a region the clinic is comfortable with. If using a foreign cloud provider, document the cross-border transfer and its safeguards in the clinic's privacy records.
- **Data subject requests:** log each request and its outcome in `audit_log` with action `PRIVACY_REQUEST`.

## 5. Regulatory notes (verify with current rules)

- **Controlled and prescription medicines:** The Philippine Food and Drug Administration (FDA) and the Dangerous Drugs Board regulate the handling, storage, and recording of controlled substances. Recording rules for controlled items (dangerous drugs) may require specific registers or forms. The clinic must confirm whether the system's records meet its licensing requirements, and may need to keep a paper or other register alongside the system. This spec does not replace legal advice.
- **Health facility licensing:** Department of Health (DOH) licensing rules for the clinic may specify storage conditions (for example, cold chain for vaccines). The system can record storage location and temperature notes, but it does not replace temperature monitoring.
- **Tax records:** if inventory cost is used for tax purposes, retain records as required by the Bureau of Internal Revenue.

## 6. Backup and disaster recovery

- Daily automated database backups, 30-day retention, stored off the primary host.
- Encrypted backups.
- Quarterly restore test documented with date and result.
- Recovery Point Objective (RPO): 24 hours. Recovery Time Objective (RTO): 8 hours.

## 7. Security acceptance checklist

- [ ] All endpoints require authentication except `/auth/login` and `/health`.
- [ ] Role checks are enforced on the server, not only hidden in the UI.
- [ ] Attempting to access another user's session or data is rejected.
- [ ] CSRF token missing or wrong returns 403.
- [ ] Account locks after 5 failed attempts.
- [ ] Passwords never appear in logs or API responses.
- [ ] Transactions table rejects UPDATE and DELETE from the application role.
- [ ] CSV import rejects files over 5 MB and non-CSV content.
- [ ] Dependency audit has no high or critical findings at release.
