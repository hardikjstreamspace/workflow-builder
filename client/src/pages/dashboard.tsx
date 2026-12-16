import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  Layers,
  Activity,
  PauseCircle,
  FileEdit,
  Plus,
  ArrowRight,
  TrendingUp,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { useWorkflows, useDashboardStats } from '@/features/workflows/hooks/use-workflows';
import { WorkflowCard } from '@/features/workflows/components/workflow-card';
import { CreateWorkflowDialog } from '@/features/workflows/components/create-workflow-dialog';

export default function DashboardPage(): React.JSX.Element {
  const [isCreateOpen, setIsCreateOpen] = React.useState(false);

  // Fetch workflows
  const { data: workflowsData, isLoading: isLoadingWorkflows } = useWorkflows({
    page: 1,
    limit: 6,
    sortBy: 'updatedAt',
    sortOrder: 'desc',
  });

  const { data: statsData, isLoading: isLoadingStats } = useDashboardStats();

  const workflows = workflowsData?.workflows || [];

  // Compute stats if stats API isn't populated or returns empty
  const total = statsData?.totalWorkflows ?? workflowsData?.meta?.total ?? workflows.length;
  const active =
    statsData?.activeWorkflows ??
    workflows.filter((w) => w.status === 'active').length;
  const inactive =
    statsData?.inactiveWorkflows ??
    workflows.filter((w) => w.status === 'inactive').length;
  const draft =
    statsData?.draftWorkflows ??
    workflows.filter((w) => w.status === 'draft').length;

  const stats = [
    {
      title: 'Total Workflows',
      value: total,
      description: 'Configured workflow pipelines',
      icon: Layers,
      color: 'text-blue-500',
      bg: 'bg-blue-500/10',
    },
    {
      title: 'Active Workflows',
      value: active,
      description: 'Listening and ready for triggers',
      icon: Activity,
      color: 'text-emerald-500',
      bg: 'bg-emerald-500/10',
    },
    {
      title: 'Inactive Workflows',
      value: inactive,
      description: 'Paused or disabled automation',
      icon: PauseCircle,
      color: 'text-amber-500',
      bg: 'bg-amber-500/10',
    },
    {
      title: 'Draft Workflows',
      value: draft,
      description: 'Work in progress',
      icon: FileEdit,
      color: 'text-purple-500',
      bg: 'bg-purple-500/10',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Welcome banner */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground mt-1">
            Overview of your automated workflows and active pipeline health.
          </p>
        </div>

        <Button onClick={() => setIsCreateOpen(true)} className="gap-2 shrink-0">
          <Plus className="h-4 w-4" />
          <span>New Workflow</span>
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.title} className="overflow-hidden shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {stat.title}
                </CardTitle>
                <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${stat.bg}`}>
                  <Icon className={`h-5 w-5 ${stat.color}`} />
                </div>
              </CardHeader>
              <CardContent>
                {isLoadingStats && isLoadingWorkflows ? (
                  <Skeleton className="h-8 w-16" />
                ) : (
                  <div className="text-2xl font-bold">{stat.value}</div>
                )}
                <p className="text-xs text-muted-foreground mt-1">
                  {stat.description}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Recent Workflows Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold tracking-tight">Recent Workflows</h2>
          </div>
          {workflows.length > 0 && (
            <Button variant="ghost" size="sm" asChild className="gap-1 text-xs">
              <Link to="/workflows">
                <span>View all</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>

        {/* Loading state */}
        {isLoadingWorkflows && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="space-y-3 rounded-xl border p-5">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-10 w-full" />
              </div>
            ))}
          </div>
        )}

        {/* Empty state */}
        {!isLoadingWorkflows && workflows.length === 0 && (
          <EmptyState
            icon={WorkflowIcon}
            title="No workflows created yet"
            description="Start building automated integrations and visual logic pipelines now."
            action={
              <Button onClick={() => setIsCreateOpen(true)} className="gap-2">
                <Plus className="h-4 w-4" />
                Create your first workflow
              </Button>
            }
          />
        )}

        {/* Grid */}
        {!isLoadingWorkflows && workflows.length > 0 && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {workflows.map((workflow) => (
              <WorkflowCard key={workflow.id} workflow={workflow} />
            ))}
          </div>
        )}
      </div>

      <CreateWorkflowDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
      />
    </div>
  );
}
