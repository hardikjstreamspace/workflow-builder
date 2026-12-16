import * as React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Navbar } from '@/components/layout/navbar';
import { Sidebar } from '@/components/layout/sidebar';
import { Breadcrumbs } from '@/components/layout/breadcrumbs';

export function AppShell(): React.JSX.Element {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const location = useLocation();

  // Full-bleed mode for the workflow canvas editor
  const isWorkflowEditor = location.pathname.includes('/edit') || location.pathname.endsWith('/new');

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar onToggleSidebar={() => setMobileOpen((prev) => !prev)} />
      <div className="flex flex-1">
        <Sidebar
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((prev) => !prev)}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />
        <main className="flex flex-1 flex-col h-[calc(100vh-64px)] overflow-hidden">
          {!isWorkflowEditor && (
            <div className="border-b px-6 py-2.5 bg-muted/20">
              <Breadcrumbs />
            </div>
          )}
          <div className={isWorkflowEditor ? 'flex-1 h-full' : 'flex-1 p-6 md:p-8 max-w-7xl mx-auto w-full'}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
