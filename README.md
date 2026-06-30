# Craftmania Inventory Admin

Custom inventory and operations backend for Craftmania Hub.

This repository focuses on the private admin system: user roles, inventory management, stock movements, import/export, image attachment, low-stock alerts, order tracking, and sales reporting. It is the custom backend that replaces Payload CMS for the business workflow.

## Highlights

- Role-based admin login with owner, manager, staff, and viewer roles
- First-owner setup flow protected by `ADMIN_SETUP_TOKEN`
- Product create/edit/deactivate workflows
- Product image upload with compression
- CSV/XLS/XLSX inventory import and CSV export
- Stock balances, reservations, adjustments, movement logs, and low-stock panels
- In-store order recording
- Online order tracking and paid-order stock deduction
- Sales dashboard for revenue, order counts, payment status, and top products
- Paystack webhook verification and expired reservation cleanup
- WhatsApp and email notification support

## Tech Stack

- Next.js 16 App Router
- React 19
- TypeScript
- Tailwind CSS
- Prisma
- PostgreSQL
- Nodemailer SMTP
- WhatsApp Cloud API
- Paystack verification APIs

## Key Paths

```text
src/app/(admin)         Admin dashboard, setup, login, users, products, sales
src/app/(frontend)/api  Backend API routes used by admin, storefront, webhooks, and cron
src/lib                 Admin auth, inventory, orders, sales, email, Paystack, WhatsApp
prisma/schema.prisma    Admin users, customers, products, stock, movements, and orders
```

## Environment Variables

Copy `.env.example` to `.env` and configure at least:

```bash
DATABASE_URI=
ADMIN_SESSION_SECRET=
ADMIN_SETUP_TOKEN=
INVENTORY_API_KEY=
CRON_SECRET=
SMTP_HOST=
SMTP_PORT=
SMTP_SECURE=
SMTP_USER=
SMTP_PASS=
SMTP_FROM_ADDRESS=
SMTP_FROM_NAME=
CONTACT_TO_EMAIL=
PAYSTACK_SECRET_KEY=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ADMIN_PHONE_NUMBER=
```

## Local Development

```bash
npm install
npm run db:generate
npm run db:push
npm run dev
```

Open `http://localhost:3000/admin`.

The first owner account is created at `/admin/setup` with `ADMIN_SETUP_TOKEN`.

## Verification

```bash
npx.cmd tsc --noEmit --pretty false
npm.cmd run lint
npm.cmd run build
```

## Deployment

Deploy on Vercel with a managed PostgreSQL database. Configure scheduled requests for:

- `/api/orders/release-expired` with `Authorization: Bearer <CRON_SECRET>`
- `/api/reports/low-stock` with `Authorization: Bearer <CRON_SECRET>`

Keep all secrets in the deployment environment.

## Related Portfolio Repository

The customer-facing storefront counterpart is published separately as `craftmania-hub-storefront`.
