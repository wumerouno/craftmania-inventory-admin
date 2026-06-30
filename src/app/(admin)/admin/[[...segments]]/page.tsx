import {
  AdminRole,
  InventoryCategory,
  InventoryMovementType,
  InventoryOfferType,
  InventoryPaymentStatus,
  type InventoryProduct,
} from '@prisma/client';
import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  adjustStockAction,
  createAdminUserAction,
  createProductAction,
  importInventoryProductsAction,
  loginAdmin,
  logoutAdmin,
  markOrderPaidAction,
  recordInStoreOrderAction,
  resetAdminUserPasswordAction,
  setAdminUserActiveAction,
  setProductActiveAction,
  setupFirstAdminAction,
  updateAdminUserRoleAction,
  updateProductAction,
} from '../actions';
import {
  getCurrentAdminUser,
  hasAnyAdminUsers,
  isAdminAuthConfigured,
  listAdminUsers,
  type CurrentAdminUser,
} from '@/lib/admin-auth';
import { getInventoryDashboard, getInventoryProductDetails, listInventoryProducts } from '@/lib/inventory';
import { listRecentInventoryOrders } from '@/lib/orders';
import { getSalesDashboard, parseSalesRange } from '@/lib/sales';

type PageArgs = {
  params: Promise<{
    segments?: string[];
  }>;
  searchParams: Promise<{
    [key: string]: string | string[] | undefined;
  }>;
};

export const dynamic = 'force-dynamic';

export default async function AdminPage({ params, searchParams }: PageArgs) {
  const [{ segments = [] }, query] = await Promise.all([params, searchParams]);
  const isLoginRoute = segments[0] === 'login';
  const isSetupRoute = segments[0] === 'setup';
  const isUsersRoute = segments[0] === 'users';
  const isSalesRoute = segments[0] === 'sales';
  const [currentAdmin, hasUsers] = await Promise.all([getCurrentAdminUser(), hasAnyAdminUsers()]);

  if (isSetupRoute) {
    if (hasUsers) {
      redirect(currentAdmin ? '/admin' : '/admin/login');
    }

    return <SetupScreen error={getQueryValue(query.error)} />;
  }

  if (isLoginRoute) {
    if (currentAdmin) {
      redirect('/admin');
    }

    if (!hasUsers) {
      redirect('/admin/setup');
    }

    return <LoginScreen error={getQueryValue(query.error)} />;
  }

  if (!currentAdmin) {
    redirect(hasUsers ? '/admin/login' : '/admin/setup');
  }

  if (isUsersRoute) {
    if (currentAdmin.role !== AdminRole.OWNER) {
      redirect('/admin?error=Only owners can manage admin users');
    }

    const adminUsers = await listAdminUsers();

    return (
      <AdminShell currentAdmin={currentAdmin}>
        <AdminUsersScreen
          users={adminUsers}
          notice={getQueryValue(query.notice)}
          error={getQueryValue(query.error)}
        />
      </AdminShell>
    );
  }

  if (isSalesRoute) {
    if (!roleAtLeast(currentAdmin.role, AdminRole.STAFF)) {
      redirect('/admin?error=Only staff can view sales');
    }

    const range = parseSalesRange(getQueryValue(query.range));
    const dashboard = await getSalesDashboard(range);

    return (
      <AdminShell currentAdmin={currentAdmin}>
        <SalesDashboardScreen
          dashboard={dashboard}
          range={range}
          notice={getQueryValue(query.notice)}
          error={getQueryValue(query.error)}
        />
      </AdminShell>
    );
  }

  if (segments[0] === 'products' && segments[1]) {
    const product = await getInventoryProductDetails(segments[1]);

    if (!product) {
      notFound();
    }

    return (
      <AdminShell currentAdmin={currentAdmin}>
        <ProductDetailScreen
          product={product}
          notice={getQueryValue(query.notice)}
          error={getQueryValue(query.error)}
          canManageInventory={roleAtLeast(currentAdmin.role, AdminRole.MANAGER)}
        />
      </AdminShell>
    );
  }

  const search = getQueryValue(query.search);
  const status = getQueryValue(query.status);
  const [dashboard, recentOrders, orderProducts] = await Promise.all([
    getInventoryDashboard({
      search,
      status: status === 'active' || status === 'inactive' || status === 'low' ? status : undefined,
    }),
    listRecentInventoryOrders(),
    listInventoryProducts(),
  ]);
  const canManageInventory = roleAtLeast(currentAdmin.role, AdminRole.MANAGER);
  const canHandleOrders = roleAtLeast(currentAdmin.role, AdminRole.STAFF);

  return (
    <AdminShell currentAdmin={currentAdmin}>
      <div className="mx-auto grid max-w-[1440px] gap-6 px-5 py-6 md:px-8 xl:grid-cols-[minmax(0,1fr)_390px]">
        <section className="space-y-6">
          <StatusMessages notice={getQueryValue(query.notice)} error={getQueryValue(query.error)} />
          <MetricsGrid metrics={dashboard.metrics} />
          <InventoryTable
            products={dashboard.products}
            search={search}
            status={status}
            canManageInventory={canManageInventory}
          />
          <RecentOrdersTable orders={recentOrders} canHandleOrders={canHandleOrders} />
          <MovementsTable movements={dashboard.movements} />
        </section>

        <aside className="space-y-6">
          {canManageInventory ? (
            <>
              <ImportInventoryPanel />
              <CreateProductPanel />
            </>
          ) : null}
          {canHandleOrders ? <InStoreOrderPanel products={orderProducts} /> : null}
          {canManageInventory ? <AdjustStockPanel products={dashboard.products} locations={dashboard.locations} /> : null}
          <LowStockPanel products={dashboard.lowStockProducts} />
        </aside>
      </div>
    </AdminShell>
  );
}

function AdminShell({ children, currentAdmin }: { children: ReactNode; currentAdmin: CurrentAdminUser }) {
  return (
    <main className="min-h-screen">
      <header className="border-b border-[#e4d6df] bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-8">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#e4008c]">
              Craftmania Hub
            </p>
            <h1 className="mt-1 font-serif text-[34px] font-semibold leading-none text-[#26101d]">
              Inventory Admin
            </h1>
            <p className="mt-2 text-[12px] text-[#624d5a]">
              Signed in as {currentAdmin.name} / {labelize(currentAdmin.role)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/admin"
              className="border border-[#e4d6df] bg-white px-4 py-2 text-[12px] font-bold uppercase tracking-[0.12em] text-[#26101d] transition-colors hover:border-[#e4008c] hover:text-[#e4008c]"
            >
              Inventory
            </Link>
            {roleAtLeast(currentAdmin.role, AdminRole.STAFF) ? (
              <Link
                href="/admin/sales"
                className="border border-[#e4d6df] bg-white px-4 py-2 text-[12px] font-bold uppercase tracking-[0.12em] text-[#26101d] transition-colors hover:border-[#e4008c] hover:text-[#e4008c]"
              >
                Sales
              </Link>
            ) : null}
            {currentAdmin.role === AdminRole.OWNER ? (
              <Link
                href="/admin/users"
                className="border border-[#e4d6df] bg-white px-4 py-2 text-[12px] font-bold uppercase tracking-[0.12em] text-[#26101d] transition-colors hover:border-[#e4008c] hover:text-[#e4008c]"
              >
                Admin users
              </Link>
            ) : null}
            <a
              href="/api/admin/inventory/export"
              className="border border-[#e4d6df] bg-white px-4 py-2 text-[12px] font-bold uppercase tracking-[0.12em] text-[#26101d] transition-colors hover:border-[#e4008c] hover:text-[#e4008c]"
            >
              Export CSV
            </a>
            <form action={logoutAdmin}>
              <button
                type="submit"
                className="bg-[#26101d] px-4 py-2 text-[12px] font-bold uppercase tracking-[0.12em] text-white transition-opacity hover:opacity-90"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      {children}
    </main>
  );
}

function LoginScreen({ error }: { error?: string }) {
  const configured = isAdminAuthConfigured();

  return (
    <main className="grid min-h-screen place-items-center px-5">
      <section className="w-full max-w-[420px] border border-[#e4d6df] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#e4008c]">Admin</p>
        <h1 className="mt-2 font-serif text-[40px] font-semibold leading-none text-[#26101d]">
          Sign in
        </h1>
        <p className="mt-4 text-[14px] leading-6 text-[#624d5a]">
          Use the private inventory password configured in Vercel to access stock controls.
        </p>

        {!configured ? (
          <div className="mt-6 border border-[#d84b4b] bg-[#fff5f5] p-4 text-[13px] leading-5 text-[#8f1d1d]">
            Set <code>ADMIN_SESSION_SECRET</code> in Vercel before using this admin area.
          </div>
        ) : null}

        {error ? (
          <div className="mt-6 border border-[#d84b4b] bg-[#fff5f5] p-4 text-[13px] text-[#8f1d1d]">
            {error}
          </div>
        ) : null}

        <form action={loginAdmin} className="mt-6 space-y-4">
          <label className="block">
            <span className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#624d5a]">
              Email
            </span>
            <input
              name="email"
              type="email"
              required
              disabled={!configured}
              className="mt-2 h-12 w-full border border-[#e4d6df] bg-white px-4 text-[15px] outline-none transition-colors focus:border-[#e4008c] disabled:bg-[#f7f2f5]"
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#624d5a]">
              Password
            </span>
            <input
              name="password"
              type="password"
              required
              disabled={!configured}
              className="mt-2 h-12 w-full border border-[#e4d6df] bg-white px-4 text-[15px] outline-none transition-colors focus:border-[#e4008c] disabled:bg-[#f7f2f5]"
            />
          </label>
          <button
            type="submit"
            disabled={!configured}
            className="h-12 w-full bg-[#e4008c] text-[12px] font-bold uppercase tracking-[0.14em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Enter admin
          </button>
        </form>
      </section>
    </main>
  );
}

function SetupScreen({ error }: { error?: string }) {
  const configured = isAdminAuthConfigured() && Boolean(process.env.ADMIN_SETUP_TOKEN);

  return (
    <main className="grid min-h-screen place-items-center px-5">
      <section className="w-full max-w-[460px] border border-[#e4d6df] bg-white p-8 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#e4008c]">Admin setup</p>
        <h1 className="mt-2 font-serif text-[40px] font-semibold leading-none text-[#26101d]">
          Create owner
        </h1>
        <p className="mt-4 text-[14px] leading-6 text-[#624d5a]">
          Create the first owner account. After this, admin access uses user accounts and roles.
        </p>

        {!configured ? (
          <div className="mt-6 border border-[#d84b4b] bg-[#fff5f5] p-4 text-[13px] leading-5 text-[#8f1d1d]">
            Set <code>ADMIN_SESSION_SECRET</code> and <code>ADMIN_SETUP_TOKEN</code> in Vercel first.
          </div>
        ) : null}

        {error ? (
          <div className="mt-6 border border-[#d84b4b] bg-[#fff5f5] p-4 text-[13px] text-[#8f1d1d]">
            {error}
          </div>
        ) : null}

        <form action={setupFirstAdminAction} className="mt-6 space-y-4">
          <Field label="Name" name="name" required />
          <Field label="Email" name="email" type="email" required />
          <Field label="Password" name="password" type="password" required />
          <Field label="Setup token" name="setupToken" type="password" required />
          <button
            type="submit"
            disabled={!configured}
            className="h-12 w-full bg-[#e4008c] text-[12px] font-bold uppercase tracking-[0.14em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Create owner
          </button>
        </form>
      </section>
    </main>
  );
}

function StatusMessages({ notice, error }: { notice?: string; error?: string }) {
  if (!notice && !error) {
    return null;
  }

  return (
    <div className="space-y-3">
      {notice ? (
        <div className="border border-[#b7dfc2] bg-[#f2fbf4] px-4 py-3 text-[14px] text-[#1f6b36]">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="border border-[#d84b4b] bg-[#fff5f5] px-4 py-3 text-[14px] text-[#8f1d1d]">
          {error}
        </div>
      ) : null}
    </div>
  );
}

function AdminUsersScreen({
  users,
  notice,
  error,
}: {
  users: Awaited<ReturnType<typeof listAdminUsers>>;
  notice?: string;
  error?: string;
}) {
  return (
    <div className="mx-auto max-w-[1200px] px-5 py-6 md:px-8">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <Link href="/admin" className="text-[12px] font-bold uppercase tracking-[0.13em] text-[#e4008c]">
            Back to dashboard
          </Link>
          <h2 className="mt-2 font-serif text-[36px] font-semibold leading-none text-[#26101d]">
            Admin users
          </h2>
          <p className="mt-2 text-[13px] text-[#624d5a]">
            Manage backend access with user accounts and roles.
          </p>
        </div>
      </div>

      <StatusMessages notice={notice} error={error} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
        <section className="border border-[#e4d6df] bg-white p-5">
          <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Add admin</h3>
          <form action={createAdminUserAction} className="mt-5 space-y-4">
            <Field label="Name" name="name" required />
            <Field label="Email" name="email" type="email" required />
            <Field label="Temporary password" name="password" type="password" required />
            <SelectField label="Role" name="role" options={AdminRole} defaultValue={AdminRole.STAFF} />
            <button
              type="submit"
              className="h-11 w-full bg-[#e4008c] text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90"
            >
              Create admin
            </button>
          </form>
        </section>

        <section className="border border-[#e4d6df] bg-white">
          <div className="border-b border-[#e4d6df] px-5 py-4">
            <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Team access</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left">
              <thead className="bg-[#fbf7fa]">
                <tr>
                  {['User', 'Role', 'Status', 'Last login', 'Created', 'Password', 'Access'].map((heading) => (
                    <th
                      key={heading}
                      className="border-b border-[#e4d6df] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id} className="border-b border-[#f0e4eb] last:border-0">
                    <td className="px-4 py-4">
                      <p className="text-[14px] font-semibold text-[#26101d]">{user.name}</p>
                      <p className="mt-1 text-[12px] text-[#624d5a]">{user.email}</p>
                    </td>
                    <td className="px-4 py-4">
                      <form action={updateAdminUserRoleAction.bind(null, user.id)} className="flex gap-2">
                        <select name="role" defaultValue={user.role} className={fieldClassName}>
                          {Object.values(AdminRole).map((role) => (
                            <option key={role} value={role}>
                              {labelize(role)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          className="h-11 border border-[#e4d6df] px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-[#26101d] hover:border-[#e4008c] hover:text-[#e4008c]"
                        >
                          Save
                        </button>
                      </form>
                    </td>
                    <td className="px-4 py-4 text-[13px] text-[#624d5a]">
                      {user.active ? 'Active' : 'Inactive'}
                    </td>
                    <td className="px-4 py-4 text-[12px] text-[#624d5a]">
                      {user.lastLoginAt ? user.lastLoginAt.toLocaleString('en-GB') : '-'}
                    </td>
                    <td className="px-4 py-4 text-[12px] text-[#624d5a]">
                      {user.createdAt.toLocaleString('en-GB')}
                    </td>
                    <td className="px-4 py-4">
                      <form action={resetAdminUserPasswordAction.bind(null, user.id)} className="flex gap-2">
                        <input
                          name="password"
                          type="password"
                          placeholder="New password"
                          required
                          className={fieldClassName}
                        />
                        <button
                          type="submit"
                          className="h-11 border border-[#e4d6df] px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-[#26101d] hover:border-[#e4008c] hover:text-[#e4008c]"
                        >
                          Reset
                        </button>
                      </form>
                    </td>
                    <td className="px-4 py-4">
                      <form action={setAdminUserActiveAction.bind(null, user.id, !user.active)}>
                        <button
                          type="submit"
                          className="border border-[#e4d6df] px-3 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#624d5a] hover:border-[#e4008c] hover:text-[#e4008c]"
                        >
                          {user.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function SalesDashboardScreen({
  dashboard,
  range,
  notice,
  error,
}: {
  dashboard: Awaited<ReturnType<typeof getSalesDashboard>>;
  range: ReturnType<typeof parseSalesRange>;
  notice?: string;
  error?: string;
}) {
  const maxRevenue = Math.max(...dashboard.revenueTrend.map((item) => item.revenue), 1);
  const metrics = [
    { label: 'Paid revenue', value: formatMoney(dashboard.metrics.paidRevenue) },
    { label: 'Paid orders', value: dashboard.metrics.paidOrderCount.toLocaleString() },
    { label: 'Average order', value: formatMoney(dashboard.metrics.averageOrderValue) },
    { label: 'Units sold', value: dashboard.metrics.unitsSold.toLocaleString() },
    { label: 'Pending orders', value: dashboard.metrics.pendingOrderCount.toLocaleString() },
    { label: 'Failed orders', value: dashboard.metrics.failedOrderCount.toLocaleString() },
  ];

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 md:px-8">
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <Link href="/admin" className="text-[12px] font-bold uppercase tracking-[0.13em] text-[#e4008c]">
            Back to inventory
          </Link>
          <h2 className="mt-2 font-serif text-[36px] font-semibold leading-none text-[#26101d]">
            Sales dashboard
          </h2>
          <p className="mt-2 text-[13px] text-[#624d5a]">
            Paid order performance from the custom inventory backend / {dashboard.rangeLabel}
          </p>
        </div>

        <form action="/admin/sales" className="grid gap-2 sm:grid-cols-[180px_110px]">
          <select name="range" defaultValue={range} className={fieldClassName}>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
          </select>
          <button
            type="submit"
            className="mt-2 h-11 bg-[#26101d] px-4 text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90 sm:mt-0"
          >
            Apply
          </button>
        </form>
      </div>

      <div className="mb-6">
        <StatusMessages notice={notice} error={error} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {metrics.map((item) => (
          <MetricCard key={item.label} label={item.label} value={item.value} />
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <section className="space-y-6">
          <section className="border border-[#e4d6df] bg-white">
            <div className="border-b border-[#e4d6df] px-5 py-4">
              <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Revenue trend</h3>
              <p className="mt-1 text-[12px] text-[#624d5a]">
                Showing the latest {dashboard.revenueTrend.length || 0} paid sales period(s).
              </p>
            </div>
            <div className="space-y-4 p-5">
              {dashboard.revenueTrend.length ? (
                dashboard.revenueTrend.map((item) => {
                  const width = Math.max((item.revenue / maxRevenue) * 100, item.revenue > 0 ? 4 : 0);

                  return (
                    <div key={item.label} className="grid gap-3 md:grid-cols-[100px_minmax(0,1fr)_150px] md:items-center">
                      <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#624d5a]">
                        {item.label}
                      </p>
                      <div className="h-3 bg-[#f7edf3]">
                        <div className="h-full bg-[#e4008c]" style={{ width: `${width}%` }} />
                      </div>
                      <p className="text-[13px] font-semibold text-[#26101d]">
                        {formatMoney(item.revenue)} / {item.orders} order{item.orders === 1 ? '' : 's'}
                      </p>
                    </div>
                  );
                })
              ) : (
                <p className="py-8 text-center text-[14px] text-[#624d5a]">No paid sales in this range.</p>
              )}
            </div>
          </section>

          <section className="border border-[#e4d6df] bg-white">
            <div className="border-b border-[#e4d6df] px-5 py-4">
              <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Top products</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead className="bg-[#fbf7fa]">
                  <tr>
                    {['SKU', 'Product', 'Units', 'Revenue'].map((heading) => (
                      <th
                        key={heading}
                        className="border-b border-[#e4d6df] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dashboard.topProducts.length ? (
                    dashboard.topProducts.map((product) => (
                      <tr key={product.productId} className="border-b border-[#f0e4eb] last:border-0">
                        <td className="px-4 py-4 text-[13px] font-bold text-[#26101d]">{product.sku}</td>
                        <td className="px-4 py-4 text-[13px] text-[#624d5a]">{product.name}</td>
                        <td className="px-4 py-4 text-[13px] font-semibold text-[#26101d]">{product.units}</td>
                        <td className="px-4 py-4 text-[13px] font-semibold text-[#26101d]">
                          {formatMoney(product.revenue)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="px-4 py-10 text-center text-[14px] text-[#624d5a]">
                        No product sales in this range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </section>

        <aside className="space-y-6">
          <section className="border border-[#e4d6df] bg-white">
            <div className="border-b border-[#e4d6df] px-5 py-4">
              <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Payment methods</h3>
            </div>
            <div className="divide-y divide-[#f0e4eb]">
              {dashboard.paymentMethods.length ? (
                dashboard.paymentMethods.map((method) => (
                  <div key={method.method} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div>
                      <p className="text-[14px] font-semibold text-[#26101d]">{labelize(method.method)}</p>
                      <p className="mt-1 text-[12px] text-[#624d5a]">
                        {method.orders} order{method.orders === 1 ? '' : 's'}
                      </p>
                    </div>
                    <p className="text-[13px] font-semibold text-[#26101d]">{formatMoney(method.revenue)}</p>
                  </div>
                ))
              ) : (
                <p className="px-5 py-10 text-center text-[14px] text-[#624d5a]">No paid orders yet.</p>
              )}
            </div>
          </section>

          <section className="border border-[#e4d6df] bg-white">
            <div className="border-b border-[#e4d6df] px-5 py-4">
              <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Recent paid orders</h3>
            </div>
            <div className="divide-y divide-[#f0e4eb]">
              {dashboard.recentPaidOrders.length ? (
                dashboard.recentPaidOrders.map((order) => (
                  <div key={order.id} className="px-5 py-4">
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-[13px] font-bold text-[#26101d]">{order.orderNumber}</p>
                      <p className="text-[13px] font-semibold text-[#26101d]">
                        {formatMoney(Number(order.totalAmount))}
                      </p>
                    </div>
                    <p className="mt-2 text-[13px] text-[#624d5a]">{order.customerName}</p>
                    <p className="mt-1 text-[12px] text-[#624d5a]">
                      {order.createdAt.toLocaleString('en-GB')} / {order.items.reduce((sum, item) => sum + item.quantity, 0)} item
                      {order.items.reduce((sum, item) => sum + item.quantity, 0) === 1 ? '' : 's'}
                    </p>
                  </div>
                ))
              ) : (
                <p className="px-5 py-10 text-center text-[14px] text-[#624d5a]">No paid orders in this range.</p>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function ProductDetailScreen({
  product,
  notice,
  error,
  canManageInventory,
}: {
  product: NonNullable<Awaited<ReturnType<typeof getInventoryProductDetails>>>;
  notice?: string;
  error?: string;
  canManageInventory: boolean;
}) {
  return (
    <div className="mx-auto max-w-[1200px] px-5 py-6 md:px-8">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <Link href="/admin" className="text-[12px] font-bold uppercase tracking-[0.13em] text-[#e4008c]">
            Back to dashboard
          </Link>
          <h2 className="mt-2 font-serif text-[36px] font-semibold leading-none text-[#26101d]">
            {product.name}
          </h2>
          <p className="mt-2 text-[13px] text-[#624d5a]">
            {product.sku} / {product.active ? 'Active' : 'Inactive'}
          </p>
        </div>
        {canManageInventory ? (
          <form action={setProductActiveAction.bind(null, product.id, !product.active)}>
            <button
              type="submit"
              className="h-11 border border-[#e4d6df] bg-white px-5 text-[12px] font-bold uppercase tracking-[0.13em] text-[#26101d] transition-colors hover:border-[#e4008c] hover:text-[#e4008c]"
            >
              {product.active ? 'Deactivate product' : 'Reactivate product'}
            </button>
          </form>
        ) : null}
      </div>

      <StatusMessages notice={notice} error={error} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[420px_minmax(0,1fr)]">
        <section className="border border-[#e4d6df] bg-white p-5">
          <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Edit product</h3>
          {product.imageUrl ? (
            <div className="relative mt-5 h-56 overflow-hidden border border-[#e4d6df] bg-[#fbf7fa]">
              <Image src={product.imageUrl} alt={product.name} fill unoptimized className="object-cover" />
            </div>
          ) : null}
          {canManageInventory ? (
            <form action={updateProductAction.bind(null, product.id)} encType="multipart/form-data" className="mt-5 space-y-4">
              <Field label="SKU" name="sku" defaultValue={product.sku} required />
              <Field label="Product name" name="name" defaultValue={product.name} required />
              <Field label="Description" name="description" defaultValue={product.description || ''} />
              <Field label="Image URL or path" name="imageUrl" defaultValue={product.imageUrl || ''} />
              <FileField label="Upload/replace image" name="imageFile" accept="image/jpeg,image/png,image/webp" />
              <SelectField label="Category" name="category" options={InventoryCategory} defaultValue={product.category} />
              <SelectField label="Offer type" name="offerType" options={InventoryOfferType} defaultValue={product.offerType} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Unit" name="unitOfMeasure" defaultValue={product.unitOfMeasure} required />
                <Field label="Reorder" name="minStockLevel" type="number" defaultValue={String(product.minStockLevel)} required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Price" name="price" type="number" step="0.01" defaultValue={String(product.price)} required />
                <Field label="Cost" name="costPrice" type="number" step="0.01" defaultValue={product.costPrice ? String(product.costPrice) : ''} />
              </div>
              <button
                type="submit"
                className="h-11 w-full bg-[#e4008c] text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90"
              >
                Save product
              </button>
            </form>
          ) : (
            <p className="mt-5 text-[14px] leading-6 text-[#624d5a]">
              Your role can view product details but cannot edit inventory records.
            </p>
          )}
        </section>

        <section className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MetricCard label="Available" value={getAvailable(product).toLocaleString()} />
            <MetricCard label="On hand" value={product.balances.reduce((sum, item) => sum + item.onHand, 0).toLocaleString()} />
            <MetricCard label="Reserved" value={product.balances.reduce((sum, item) => sum + item.reserved, 0).toLocaleString()} />
            <MetricCard label="Damaged" value={product.balances.reduce((sum, item) => sum + item.damaged, 0).toLocaleString()} />
          </div>

          <section className="border border-[#e4d6df] bg-white">
            <div className="border-b border-[#e4d6df] px-5 py-4">
              <h3 className="font-serif text-[28px] font-semibold text-[#26101d]">Product movement history</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead className="bg-[#fbf7fa]">
                  <tr>
                    {['When', 'Location', 'Movement', 'Change', 'Balance', 'Reason'].map((heading) => (
                      <th
                        key={heading}
                        className="border-b border-[#e4d6df] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {product.movements.length ? (
                    product.movements.map((movement) => (
                      <tr key={movement.id} className="border-b border-[#f0e4eb] last:border-0">
                        <td className="px-4 py-4 text-[12px] text-[#624d5a]">
                          {movement.createdAt.toLocaleString('en-GB')}
                        </td>
                        <td className="px-4 py-4 text-[13px] text-[#624d5a]">{movement.location.name}</td>
                        <td className="px-4 py-4 text-[13px] text-[#624d5a]">
                          {formatMovementType(movement.movementType)}
                        </td>
                        <td className="px-4 py-4 text-[13px] font-bold text-[#26101d]">
                          {movement.change > 0 ? `+${movement.change}` : movement.change}
                        </td>
                        <td className="px-4 py-4 text-[13px] text-[#624d5a]">{movement.balanceAfter}</td>
                        <td className="px-4 py-4 text-[13px] text-[#624d5a]">{movement.reason}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-[14px] text-[#624d5a]">
                        No movement history for this product yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </section>
      </div>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-[#e4d6df] bg-white p-5">
      <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]">{label}</p>
      <p className="mt-3 font-serif text-[30px] font-semibold leading-none text-[#26101d]">{value}</p>
    </div>
  );
}

function MetricsGrid({
  metrics,
}: {
  metrics: {
    totalSkuCount: number;
    totalOnHand: number;
    lowStockCount: number;
    inventoryValue: number;
  };
}) {
  const items = [
    { label: 'Active SKUs', value: metrics.totalSkuCount.toLocaleString() },
    { label: 'Units on hand', value: metrics.totalOnHand.toLocaleString() },
    { label: 'Low stock', value: metrics.lowStockCount.toLocaleString() },
    { label: 'Stock value', value: formatMoney(metrics.inventoryValue) },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="border border-[#e4d6df] bg-white p-5">
          <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]">{item.label}</p>
          <p className="mt-3 font-serif text-[34px] font-semibold leading-none text-[#26101d]">
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}

function InventoryTable({
  products,
  search,
  status,
  canManageInventory,
}: {
  products: Awaited<ReturnType<typeof getInventoryDashboard>>['products'];
  search?: string;
  status?: string;
  canManageInventory: boolean;
}) {
  return (
    <section className="border border-[#e4d6df] bg-white">
      <div className="border-b border-[#e4d6df] px-5 py-4">
        <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Products</h2>
        <form action="/admin" className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_170px_120px]">
          <input
            name="search"
            defaultValue={search}
            placeholder="Search SKU, name, or description"
            className={fieldClassName}
          />
          <select name="status" defaultValue={status || ''} className={fieldClassName}>
            <option value="">All products</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="low">Low stock</option>
          </select>
          <button
            type="submit"
            className="mt-2 h-11 bg-[#26101d] text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90 md:mt-0"
          >
            Filter
          </button>
        </form>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-left">
          <thead className="bg-[#fbf7fa]">
            <tr>
              {['SKU', 'Product', 'Type', 'Available', 'Reorder', 'Price', 'Actions'].map((heading) => (
                <th
                  key={heading}
                  className="border-b border-[#e4d6df] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {products.length ? (
              products.map((product) => {
                const available = getAvailable(product);
                const low = available <= product.minStockLevel;

                return (
                  <tr key={product.id} className="border-b border-[#f0e4eb] last:border-0">
                    <td className="px-4 py-4 text-[13px] font-bold text-[#26101d]">{product.sku}</td>
                    <td className="px-4 py-4">
                      <p className="text-[14px] font-semibold text-[#26101d]">{product.name}</p>
                      <p className="mt-1 text-[12px] text-[#624d5a]">{formatCategory(product.category)}</p>
                    </td>
                    <td className="px-4 py-4 text-[13px] text-[#624d5a]">
                      {formatOfferType(product.offerType)}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-block min-w-12 px-3 py-1 text-center text-[13px] font-bold ${
                          low ? 'bg-[#fff5f5] text-[#a21f1f]' : 'bg-[#f2fbf4] text-[#1f6b36]'
                        }`}
                      >
                        {available}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-[13px] text-[#624d5a]">{product.minStockLevel}</td>
                    <td className="px-4 py-4 text-[13px] font-semibold text-[#26101d]">
                      {formatMoney(Number(product.price))}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/products/${product.id}`}
                          className="border border-[#e4d6df] px-3 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#26101d] hover:border-[#e4008c] hover:text-[#e4008c]"
                        >
                          {canManageInventory ? 'Edit' : 'View'}
                        </Link>
                        {canManageInventory ? (
                          <form action={setProductActiveAction.bind(null, product.id, !product.active)}>
                            <button
                              type="submit"
                              className="border border-[#e4d6df] px-3 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#624d5a] hover:border-[#e4008c] hover:text-[#e4008c]"
                            >
                              {product.active ? 'Deactivate' : 'Reactivate'}
                            </button>
                          </form>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-[14px] text-[#624d5a]">
                  No inventory products yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MovementsTable({
  movements,
}: {
  movements: Awaited<ReturnType<typeof getInventoryDashboard>>['movements'];
}) {
  return (
    <section className="border border-[#e4d6df] bg-white">
      <div className="border-b border-[#e4d6df] px-5 py-4">
        <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Recent movement log</h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead className="bg-[#fbf7fa]">
            <tr>
              {['When', 'SKU', 'Movement', 'Change', 'Balance', 'Reason'].map((heading) => (
                <th
                  key={heading}
                  className="border-b border-[#e4d6df] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {movements.length ? (
              movements.map((movement) => (
                <tr key={movement.id} className="border-b border-[#f0e4eb] last:border-0">
                  <td className="px-4 py-4 text-[12px] text-[#624d5a]">
                    {movement.createdAt.toLocaleString('en-GB')}
                  </td>
                  <td className="px-4 py-4 text-[13px] font-bold text-[#26101d]">{movement.product.sku}</td>
                  <td className="px-4 py-4 text-[13px] text-[#624d5a]">
                    {formatMovementType(movement.movementType)}
                  </td>
                  <td className="px-4 py-4 text-[13px] font-bold text-[#26101d]">
                    {movement.change > 0 ? `+${movement.change}` : movement.change}
                  </td>
                  <td className="px-4 py-4 text-[13px] text-[#624d5a]">{movement.balanceAfter}</td>
                  <td className="px-4 py-4 text-[13px] text-[#624d5a]">{movement.reason}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[14px] text-[#624d5a]">
                  No stock movements yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RecentOrdersTable({
  orders,
  canHandleOrders,
}: {
  orders: Awaited<ReturnType<typeof listRecentInventoryOrders>>;
  canHandleOrders: boolean;
}) {
  return (
    <section className="border border-[#e4d6df] bg-white">
      <div className="border-b border-[#e4d6df] px-5 py-4">
        <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Recent orders</h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-left">
          <thead className="bg-[#fbf7fa]">
            <tr>
              {['When', 'Order', 'Customer', 'Items', 'Payment', 'Total', 'Actions'].map((heading) => (
                <th
                  key={heading}
                  className="border-b border-[#e4d6df] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.13em] text-[#624d5a]"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {orders.length ? (
              orders.map((order) => (
                <tr key={order.id} className="border-b border-[#f0e4eb] last:border-0">
                  <td className="px-4 py-4 text-[12px] text-[#624d5a]">
                    {order.createdAt.toLocaleString('en-GB')}
                  </td>
                  <td className="px-4 py-4 text-[13px] font-bold text-[#26101d]">{order.orderNumber}</td>
                  <td className="px-4 py-4">
                    <p className="text-[13px] font-semibold text-[#26101d]">{order.customerName}</p>
                    <p className="mt-1 text-[12px] text-[#624d5a]">{order.phone}</p>
                  </td>
                  <td className="px-4 py-4 text-[13px] text-[#624d5a]">
                    {order.items.reduce((sum, item) => sum + item.quantity, 0)}
                  </td>
                  <td className="px-4 py-4 text-[13px] text-[#624d5a]">
                    {labelize(order.paymentStatus)}
                  </td>
                  <td className="px-4 py-4 text-[13px] font-semibold text-[#26101d]">
                    {formatMoney(Number(order.totalAmount))}
                  </td>
                  <td className="px-4 py-4">
                    {canHandleOrders && order.paymentStatus === InventoryPaymentStatus.PENDING ? (
                      <form action={markOrderPaidAction.bind(null, order.id)}>
                        <button
                          type="submit"
                          className="border border-[#e4d6df] px-3 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#26101d] hover:border-[#e4008c] hover:text-[#e4008c]"
                        >
                          Mark paid
                        </button>
                      </form>
                    ) : (
                      <span className="text-[12px] text-[#624d5a]">-</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-[14px] text-[#624d5a]">
                  No custom inventory orders yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ImportInventoryPanel() {
  return (
    <section className="border border-[#e4d6df] bg-white p-5">
      <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Import inventory</h2>
      <p className="mt-2 text-[13px] leading-5 text-[#624d5a]">
        Upload CSV, XLSX, or XLS files. Rows are matched by SKU; include available or quantity to set stock counts.
      </p>
      <form action={importInventoryProductsAction} encType="multipart/form-data" className="mt-5 space-y-4">
        <FileField label="Inventory file" name="inventoryFile" accept=".csv,.xlsx,.xls" required />
        <button
          type="submit"
          className="h-11 w-full bg-[#26101d] text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90"
        >
          Import file
        </button>
      </form>
    </section>
  );
}

function CreateProductPanel() {
  return (
    <section className="border border-[#e4d6df] bg-white p-5">
      <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Add product</h2>
      <form action={createProductAction} encType="multipart/form-data" className="mt-5 space-y-4">
        <Field label="SKU" name="sku" required />
        <Field label="Product name" name="name" required />
        <Field label="Description" name="description" />
        <Field label="Image URL or path" name="imageUrl" />
        <FileField label="Upload image" name="imageFile" accept="image/jpeg,image/png,image/webp" />
        <SelectField label="Category" name="category" options={InventoryCategory} />
        <SelectField label="Offer type" name="offerType" options={InventoryOfferType} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Unit" name="unitOfMeasure" defaultValue="pcs" required />
          <Field label="Reorder" name="minStockLevel" type="number" defaultValue="5" required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price" name="price" type="number" step="0.01" defaultValue="0" required />
          <Field label="Cost" name="costPrice" type="number" step="0.01" />
        </div>
        <Field label="Opening stock" name="initialQuantity" type="number" defaultValue="0" required />
        <button
          type="submit"
          className="h-11 w-full bg-[#e4008c] text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90"
        >
          Create product
        </button>
      </form>
    </section>
  );
}

function InStoreOrderPanel({
  products,
}: {
  products: Awaited<ReturnType<typeof getInventoryDashboard>>['products'];
}) {
  const activeProducts = products.filter((product) => product.active);

  return (
    <section className="border border-[#e4d6df] bg-white p-5">
      <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Record in-store sale</h2>
      <form action={recordInStoreOrderAction} className="mt-5 space-y-4">
        <Field label="Customer name" name="customerName" defaultValue="Walk-in customer" />
        <Field label="Phone" name="phone" />
        <label className="block">
          <FieldLabel>Product</FieldLabel>
          <select name="productId" required className={fieldClassName} disabled={!activeProducts.length}>
            <option value="">Select product</option>
            {activeProducts.map((product) => (
              <option key={product.id} value={product.id}>
                {product.sku} - {product.name} ({getAvailable(product)} available)
              </option>
            ))}
          </select>
        </label>
        <Field label="Quantity" name="quantity" type="number" defaultValue="1" required />
        <button
          type="submit"
          disabled={!activeProducts.length}
          className="h-11 w-full bg-[#e4008c] text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Record sale
        </button>
      </form>
    </section>
  );
}

function AdjustStockPanel({
  products,
  locations,
}: {
  products: Awaited<ReturnType<typeof getInventoryDashboard>>['products'];
  locations: Awaited<ReturnType<typeof getInventoryDashboard>>['locations'];
}) {
  return (
    <section className="border border-[#e4d6df] bg-white p-5">
      <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Adjust stock</h2>
      <form action={adjustStockAction} className="mt-5 space-y-4">
        <label className="block">
          <FieldLabel>Product</FieldLabel>
          <select name="productId" required className={fieldClassName} disabled={!products.length}>
            <option value="">Select product</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.sku} - {product.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <FieldLabel>Location</FieldLabel>
          <select name="locationId" className={fieldClassName}>
            <option value="">Default location</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </label>
        <SelectField label="Movement" name="movementType" options={InventoryMovementType} />
        <Field label="Adjustment" name="adjustment" type="number" required />
        <Field label="Reason" name="reason" required />
        <Field label="Notes" name="notes" />
        <button
          type="submit"
          disabled={!products.length}
          className="h-11 w-full bg-[#26101d] text-[12px] font-bold uppercase tracking-[0.13em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Apply adjustment
        </button>
      </form>
    </section>
  );
}

function LowStockPanel({ products }: { products: InventoryProduct[] }) {
  return (
    <section className="border border-[#e4d6df] bg-white p-5">
      <h2 className="font-serif text-[28px] font-semibold text-[#26101d]">Low stock</h2>
      <div className="mt-4 space-y-3">
        {products.length ? (
          products.slice(0, 8).map((product) => (
            <div key={product.id} className="flex items-center justify-between border-b border-[#f0e4eb] pb-3">
              <div>
                <p className="text-[14px] font-semibold text-[#26101d]">{product.name}</p>
                <p className="text-[12px] text-[#624d5a]">{product.sku}</p>
              </div>
              <span className="bg-[#fff5f5] px-3 py-1 text-[12px] font-bold text-[#a21f1f]">
                Reorder at {product.minStockLevel}
              </span>
            </div>
          ))
        ) : (
          <p className="text-[14px] text-[#624d5a]">No low-stock products.</p>
        )}
      </div>
    </section>
  );
}

function Field({
  label,
  name,
  type = 'text',
  defaultValue,
  step,
  required,
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string;
  step?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <FieldLabel>{label}</FieldLabel>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue}
        step={step}
        required={required}
        className={fieldClassName}
      />
    </label>
  );
}

function FileField({
  label,
  name,
  accept,
  required,
}: {
  label: string;
  name: string;
  accept: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <FieldLabel>{label}</FieldLabel>
      <input
        name={name}
        type="file"
        accept={accept}
        required={required}
        className={`${fieldClassName} pt-2`}
      />
      {accept.includes('image') ? (
        <span className="mt-2 block text-[12px] leading-5 text-[#624d5a]">
          JPEG, PNG, or WebP. Original max 5MB; stored image is compressed to 300KB.
        </span>
      ) : null}
    </label>
  );
}

function SelectField({
  label,
  name,
  options,
  defaultValue,
}: {
  label: string;
  name: string;
  options: Record<string, string>;
  defaultValue?: string;
}) {
  return (
    <label className="block">
      <FieldLabel>{label}</FieldLabel>
      <select name={name} required defaultValue={defaultValue} className={fieldClassName}>
        {Object.values(options).map((value) => (
          <option key={value} value={value}>
            {labelize(value)}
          </option>
        ))}
      </select>
    </label>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#624d5a]">{children}</span>;
}

const fieldClassName =
  'mt-2 h-11 w-full border border-[#e4d6df] bg-white px-3 text-[14px] text-[#26101d] outline-none transition-colors focus:border-[#e4008c] disabled:bg-[#f7f2f5]';

function getAvailable(product: Awaited<ReturnType<typeof getInventoryDashboard>>['products'][number]) {
  return product.balances.reduce((sum, balance) => sum + balance.available, 0);
}

function formatMoney(value: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatCategory(value: InventoryCategory) {
  return labelize(value);
}

function formatOfferType(value: InventoryOfferType) {
  return labelize(value);
}

function formatMovementType(value: InventoryMovementType) {
  return labelize(value);
}

function labelize(value: string) {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function roleAtLeast(actual: AdminRole, required: AdminRole) {
  const rank: Record<AdminRole, number> = {
    [AdminRole.VIEWER]: 0,
    [AdminRole.STAFF]: 1,
    [AdminRole.MANAGER]: 2,
    [AdminRole.OWNER]: 3,
  };

  return rank[actual] >= rank[required];
}
