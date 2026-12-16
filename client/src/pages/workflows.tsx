import * as React from 'react';
import { WorkflowList } from '@/features/workflows/components/workflow-list';

export default function WorkflowsPage(): React.JSX.Element {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Workflows</h1>
        <p className="text-muted-foreground mt-1">
          Manage, inspect, duplicate, and design your automation workflows.
        </p>
      </div>

      <WorkflowList />
    </div>
  );
}
