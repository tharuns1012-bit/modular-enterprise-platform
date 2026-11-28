import { Fragment, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import type { Role } from './api';
import { useAuth } from './auth';
import { Badge } from './ui';
import { NotificationBell, NotificationsProvider } from './notifications';
import { CartButton, CartProvider } from './cart';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Enterprises from './pages/Enterprises';
import Products from './pages/Products';
import People from './pages/People';
import Orders from './pages/Orders';
import Crm from './pages/Crm';
import Finance from './pages/Finance';
import Users from './pages/Users';
import Activity from './pages/Activity';
import Invoice from './pages/Invoice';
import Register from './pages/Register';
import Analytics from './pages/Analytics';
import PayuSimulator from './pages/PayuSimulator';

const ALL: Role[] = ['SUPER_ADMIN', 'ENTERPRISE', 'SELLER', 'BUYER'];

/** Single source of truth for navigation + route access (the API enforces the same rules). */
const MODULES: { path: string; label: string | ((r: Role) => string); roles: Role[]; el: ReactNode }[] = [
  { path: '/dashboard', label: 'Dashboard', roles: ALL, el: <Dashboard /> },
  { path: '/enterprises', label: 'Enterprises', roles: ['SUPER_ADMIN'], el: <Enterprises /> },
  { path: '/products', label: (r) => (r === 'BUYER' ? 'Shop' : 'Products'), roles: ALL, el: <Products /> },
  { path: '/sellers', label: 'Sellers', roles: ['SUPER_ADMIN', 'ENTERPRISE'], el: <People kind="sellers" /> },
  { path: '/buyers', label: (r) => (r === 'SELLER' ? 'My Buyers' : 'Buyers'), roles: ['SUPER_ADMIN', 'ENTERPRISE', 'SELLER'], el: <People kind="buyers" /> },
  { path: '/orders', label: (r) => (r === 'BUYER' ? 'My Orders' : 'Orders'), roles: ALL, el: <Orders /> },
  { path: '/crm', label: 'CRM', roles: ['SUPER_ADMIN', 'ENTERPRISE'], el: <Crm /> },
  { path: '/analytics', label: 'Analytics', roles: ['SUPER_ADMIN', 'ENTERPRISE', 'SELLER'], el: <Analytics /> },
  { path: '/finance', label: (r) => (r === 'SELLER' ? 'My Sales' : 'Finance'), roles: ['SUPER_ADMIN', 'ENTERPRISE', 'SELLER'], el: <Finance /> },
  { path: '/users', label: 'Users', roles: ['SUPER_ADMIN'], el: <Users /> },
  { path: '/activity', label: 'Activity', roles: ['SUPER_ADMIN'], el: <Activity /> },
];

function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  if (!user) return <Navigate to="/login" replace />;
  const nav = MODULES.filter((m) => m.roles.includes(user.role));

  const isBuyer = user.role === 'BUYER';
  // Only buyers have a cart; everyone else renders the same layout without it.
  const WithCart = isBuyer ? CartProvider : Fragment;
  return (
    <NotificationsProvider>
    <WithCart>
    <div className="min-h-screen bg-gray-50 md:flex">
      <aside className={`${open ? 'block' : 'hidden'} w-full bg-slate-900 text-slate-200 md:block md:min-h-screen md:w-60 md:shrink-0`}>
        <div className="px-5 py-5 text-lg font-semibold text-white">EnterpriseHub</div>
        <nav className="space-y-1 px-3 pb-4">
          {nav.map((m) => (
            <NavLink key={m.path} to={m.path} onClick={() => setOpen(false)}
              className={({ isActive }) => `relative block rounded-lg px-3 py-2 text-sm ${isActive ? 'text-white' : 'hover:bg-slate-800'}`}>
              {({ isActive }) => (
                <>
                  {/* One shared highlight that slides between items (layoutId). */}
                  {isActive && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-lg bg-indigo-600" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                  <span className="relative">{typeof m.label === 'function' ? m.label(user.role) : m.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="flex-1">
        <header className="flex items-center justify-between border-b bg-white px-4 py-3 md:px-8">
          <button className="rounded p-1 text-gray-600 md:hidden" onClick={() => setOpen(!open)} aria-label="Toggle menu">☰</button>
          <div className="text-sm text-gray-500">{user.enterpriseName ?? 'Platform'}</div>
          <div className="flex items-center gap-3">
            {isBuyer && <CartButton />}
            <NotificationBell />
            <div className="text-right">
              <div className="text-sm font-medium">{user.name}</div>
              <Badge value={user.role} />
            </div>
            <button onClick={logout} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-gray-50">Logout</button>
          </div>
        </header>
        <motion.main key={pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="p-4 md:p-8">
          <Outlet />
        </motion.main>
      </div>
    </div>
    </WithCart>
    </NotificationsProvider>
  );
}

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : <Navigate to="/login" replace />;
}

function Guard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { can } = useAuth();
  return can(...roles) ? <>{children}</> : <Navigate to="/dashboard" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route element={<Layout />}>
        {MODULES.map((m) => <Route key={m.path} path={m.path} element={<Guard roles={m.roles}>{m.el}</Guard>} />)}
        <Route path="/pay/:txnid" element={<Guard roles={['BUYER']}><PayuSimulator /></Guard>} />
      </Route>
      {/* Printable page: signed-in users only, but outside the app chrome so it prints cleanly. */}
      <Route path="/invoice/:id" element={<SignedIn><Invoice /></SignedIn>} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
