import * as React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface BreadcrumbsProps {
  items?: BreadcrumbItem[];
  className?: string;
}

export function Breadcrumbs({ items, className }: BreadcrumbsProps): React.JSX.Element {
  const location = useLocation();

  const computedItems: BreadcrumbItem[] = React.useMemo(() => {
    if (items) return items;

    const pathSegments = location.pathname.split('/').filter(Boolean);
    const crumbs: BreadcrumbItem[] = [];

    let currentPath = '';
    pathSegments.forEach((segment) => {
      currentPath += `/${segment}`;
      let label = segment.charAt(0).toUpperCase() + segment.slice(1);
      if (segment === 'workflows') label = 'Workflows';
      else if (segment === 'edit') label = 'Editor';
      else if (segment === 'new') label = 'New Workflow';
      else if (segment === 'settings') label = 'Settings';
      crumbs.push({ label, href: currentPath });
    });

    return crumbs;
  }, [items, location.pathname]);

  return (
    <nav aria-label="Breadcrumb" className={cn('flex items-center text-sm text-muted-foreground', className)}>
      <ol className="flex items-center space-x-1 sm:space-x-2">
        <li className="flex items-center">
          <Link
            to="/"
            className="flex items-center hover:text-foreground transition-colors"
            title="Dashboard"
          >
            <Home className="h-4 w-4" />
          </Link>
        </li>
        {computedItems.map((item, index) => {
          const isLast = index === computedItems.length - 1;
          return (
            <li key={item.label + index} className="flex items-center space-x-1 sm:space-x-2">
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" />
              {isLast || !item.href ? (
                <span className="font-medium text-foreground">{item.label}</span>
              ) : (
                <Link
                  to={item.href}
                  className="hover:text-foreground transition-colors"
                >
                  {item.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
