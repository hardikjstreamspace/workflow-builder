import * as React from 'react';
import { Link } from 'react-router-dom';
import { Compass, Home, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function NotFoundPage(): React.JSX.Element {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-4 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-6">
        <Compass className="h-10 w-10 animate-pulse" />
      </div>

      <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">404</h1>
      <p className="mt-2 text-xl font-semibold text-foreground">Page Not Found</p>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        The workflow, node, or route you requested does not exist or has been relocated.
      </p>

      <div className="mt-6 flex items-center gap-3">
        <Button variant="outline" asChild className="gap-2">
          <Link to={-1 as unknown as string}>
            <ArrowLeft className="h-4 w-4" />
            <span>Go Back</span>
          </Link>
        </Button>
        <Button asChild className="gap-2">
          <Link to="/">
            <Home className="h-4 w-4" />
            <span>Return to Dashboard</span>
          </Link>
        </Button>
      </div>
    </div>
  );
}
