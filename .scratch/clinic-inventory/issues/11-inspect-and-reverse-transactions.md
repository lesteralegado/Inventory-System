# 11: Inspect and reverse transactions

**What to build:** Give users complete, filterable stock history and let authorized users correct mistakes through safe compensating transactions.

**Blocked by:** 09: Issue stock safely with FEFO.

**Status:** ready-for-agent

- [ ] Transaction history and detail support every specified filter and preserve links to related Receipt, approval, original, and reversal records.
- [ ] ADMIN or MANAGER can reverse an eligible transaction with a mandatory reason while leaving the original unchanged.
- [ ] A transaction can have only one direct reversal, though a reversal can itself be reversed.
- [ ] A stock-reducing reversal is rejected if it would make batch on-hand negative.
- [ ] Reversals copy the original cost basis and appear immediately in stock, history, and audit views.
- [ ] AC-TXN-02 through AC-TXN-03 pass.

