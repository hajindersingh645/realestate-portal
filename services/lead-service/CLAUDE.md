# lead-service

- Disputes: a professional raises one per lead, ever, within `dispute.windowDays` (`POST /api/v1/lead/my-leads/:id/dispute`). Staff work them under `/api/v1/lead/admin/disputes` (`admin.lead.moderate`; deciding needs `admin.lead.dispute.decide`). The outcome's `meta.refund` and `meta.markFake` flags (lookup `dispute_outcome`) decide what happens; the refund itself is done by the 1-minute sweep in `server.ts`, not by the decide request
