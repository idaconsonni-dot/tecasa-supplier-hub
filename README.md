# TECASA Supplier Hub

Order planning and shipment coordination portal between TECASA and its supplier GD Jiulong.

- **Supplier portal (English):** add production dates per SAP order line, prepare shipments from ready batches and link them to an invoice, upload Commercial Invoice and Packing List, keep the price list up to date.
- **TECASA workspace (Spanish):** purchase proposal, customer coverage, Jiulong orders, shipments (ETA, vessel, BL, status), price review, SAP sync status.

Stack: React + TypeScript + Vite, Supabase (auth, Postgres with RLS, storage bucket `shipment-documents`), Netlify.

```bash
npm install
npm run dev
npm run build   # output in dist/
```

Access rules live in Supabase RLS: suppliers only see their own SAP purchase lines, production batches, shipments, documents and prices. Customer names, sales demand and stock are internal only.
