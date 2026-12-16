import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Plus, SlidersHorizontal, Workflow as WorkflowIcon } from 'lucide-react';
import type { WorkflowStatus } from '@workflow-builder/shared';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Pagination } from '@/components/ui/pagination';
import { useWorkflows } from '@/features/workflows/hooks/use-workflows';
import { WorkflowCard } from '@/features/workflows/components/workflow-card';
import { CreateWorkflowDialog } from '@/features/workflows/components/create-workflow-dialog';
import { useDebounce } from '@/hooks/use-debounce';

export function WorkflowList(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = React.useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(search, 300);

  const status = (searchParams.get('status') as WorkflowStatus | 'all') || 'all';
  const sortBy = (searchParams.get('sortBy') as 'name' | 'createdAt' | 'updatedAt') || 'updatedAt';
  const sortOrder = (searchParams.get('sortOrder') as 'asc' | 'desc') || 'desc';
  const page = parseInt(searchParams.get('page') || '1', 10);
  const limit = 9;

  const [isCreateOpen, setIsCreateOpen] = React.useState(false);

  // Sync state to URL params
  React.useEffect(() => {
    const params = new URLSearchParams(searchParams);
    if (debouncedSearch) {
      params.set('search', debouncedSearch);
    } else {
      params.delete('search');
    }
    setSearchParams(params, { replace: true });
  }, [debouncedSearch]);

  const queryParams = React.useMemo(() => {
    return {
      page,
      limit,
      search: debouncedSearch || undefined,
      status: status === 'all' ? undefined : status,
      sortBy,
      sortOrder,
    };
  }, [page, limit, debouncedSearch, status, sortBy, sortOrder]);

  const { data, isLoading, isError, error } = useWorkflows(queryParams);

  const handleStatusChange = (val: string): void => {
    const params = new URLSearchParams(searchParams);
    if (val === 'all') {
      params.delete('status');
    } else {
      params.set('status', val);
    }
    params.set('page', '1');
    setSearchParams(params);
  };

  const handleSortChange = (val: string): void => {
    const params = new URLSearchParams(searchParams);
    const [field, order] = val.split('-');
    if (field) params.set('sortBy', field);
    if (order) params.set('sortOrder', order);
    params.set('page', '1');
    setSearchParams(params);
  };

  const handlePageChange = (newPage: number): void => {
    const params = new URLSearchParams(searchParams);
    params.set('page', newPage.toString());
    setSearchParams(params);
  };

  const workflows = data?.workflows || [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      {/* Top Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search workflows by title or description..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <Select value={status} onValueChange={handleStatusChange}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={`${sortBy}-${sortOrder}`}
            onValueChange={handleSortChange}
          >
            <SelectTrigger className="w-[170px] hidden sm:flex">
              <SlidersHorizontal className="mr-2 h-4 w-4 text-muted-foreground" />
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updatedAt-desc">Recently Updated</SelectItem>
              <SelectItem value="createdAt-desc">Newest Created</SelectItem>
              <SelectItem value="name-asc">Name (A-Z)</SelectItem>
              <SelectItem value="name-desc">Name (Z-A)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button onClick={() => setIsCreateOpen(true)} className="gap-2 shrink-0">
          <Plus className="h-4 w-4" />
          <span>New Workflow</span>
        </Button>
      </div>

      {/* Error state */}
      {isError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          Failed to load workflows: {error?.message || 'Unknown error'}. Please try again later.
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="space-y-3 rounded-xl border p-5">
              <div className="flex items-center justify-between">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-12" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-10 w-full" />
              <div className="flex gap-2 pt-2">
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-4 w-12" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !isError && workflows.length === 0 && (
        <EmptyState
          icon={WorkflowIcon}
          title={search || status !== 'all' ? 'No workflows match your filters' : 'No workflows yet'}
          description={
            search || status !== 'all'
              ? 'Try modifying your search query or status filter to find what you need.'
              : 'Create your very first visual workflow to automate processes and integrate services.'
          }
          action={
            <Button onClick={() => setIsCreateOpen(true)} className="gap-2">
              <Plus className="h-4 w-4" />
              Create Workflow
            </Button>
          }
        />
      )}

      {/* Grid of Workflows */}
      {!isLoading && !isError && workflows.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {workflows.map((workflow) => (
              <WorkflowCard key={workflow.id} workflow={workflow} />
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="pt-6">
              <Pagination
                currentPage={meta.page}
                totalPages={meta.totalPages}
                onPageChange={handlePageChange}
              />
            </div>
          )}
        </>
      )}

      <CreateWorkflowDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
      />
    </div>
  );
}
