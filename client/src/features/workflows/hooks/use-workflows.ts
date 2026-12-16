import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { workflowsApi, type WorkflowListResult } from '@/api/workflows';
import type {
  CreateWorkflowRequest,
  DashboardStats,
  UpdateWorkflowRequest,
  Workflow,
  WorkflowListQuery,
  WorkflowStatus,
  WorkflowVersion,
} from '@workflow-builder/shared';
import { toast } from '@/components/ui/toast';
import type { ApiError } from '@/api/axios';

export const WORKFLOWS_QUERY_KEYS = {
  all: ['workflows'] as const,
  lists: () => [...WORKFLOWS_QUERY_KEYS.all, 'list'] as const,
  list: (params?: WorkflowListQuery) => [...WORKFLOWS_QUERY_KEYS.lists(), params] as const,
  details: () => [...WORKFLOWS_QUERY_KEYS.all, 'detail'] as const,
  detail: (id: string) => [...WORKFLOWS_QUERY_KEYS.details(), id] as const,
  versions: (id: string) => [...WORKFLOWS_QUERY_KEYS.detail(id), 'versions'] as const,
  stats: () => [...WORKFLOWS_QUERY_KEYS.all, 'stats'] as const,
};

export function useWorkflows(params?: WorkflowListQuery) {
  return useQuery<WorkflowListResult, ApiError>({
    queryKey: WORKFLOWS_QUERY_KEYS.list(params),
    queryFn: () => workflowsApi.getWorkflows(params),
  });
}

export function useWorkflow(id: string) {
  return useQuery<Workflow, ApiError>({
    queryKey: WORKFLOWS_QUERY_KEYS.detail(id),
    queryFn: () => workflowsApi.getWorkflow(id),
    enabled: Boolean(id) && id !== 'new',
  });
}

export function useWorkflowVersions(id: string) {
  return useQuery<WorkflowVersion[], ApiError>({
    queryKey: WORKFLOWS_QUERY_KEYS.versions(id),
    queryFn: () => workflowsApi.getVersions(id),
    enabled: Boolean(id) && id !== 'new',
  });
}

export function useDashboardStats() {
  return useQuery<DashboardStats, ApiError>({
    queryKey: WORKFLOWS_QUERY_KEYS.stats(),
    queryFn: () => workflowsApi.getDashboardStats(),
  });
}

export function useCreateWorkflow() {
  const queryClient = useQueryClient();

  return useMutation<Workflow, ApiError, CreateWorkflowRequest>({
    mutationFn: (data: CreateWorkflowRequest) => workflowsApi.createWorkflow(data),
    onSuccess: (newWorkflow) => {
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.stats() });
      toast.success(`Workflow "${newWorkflow.name}" created successfully`);
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to create workflow');
    },
  });
}

export function useUpdateWorkflow() {
  const queryClient = useQueryClient();

  return useMutation<Workflow, ApiError, { id: string; data: UpdateWorkflowRequest }>({
    mutationFn: ({ id, data }) => workflowsApi.updateWorkflow(id, data),
    onSuccess: (updatedWorkflow) => {
      queryClient.setQueryData(
        WORKFLOWS_QUERY_KEYS.detail(updatedWorkflow.id),
        updatedWorkflow
      );
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.stats() });
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to update workflow');
    },
  });
}

export function useDeleteWorkflow() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: (id: string) => workflowsApi.deleteWorkflow(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.stats() });
      toast.success('Workflow deleted successfully');
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to delete workflow');
    },
  });
}

export function useDuplicateWorkflow() {
  const queryClient = useQueryClient();

  return useMutation<Workflow, ApiError, string>({
    mutationFn: (id: string) => workflowsApi.duplicateWorkflow(id),
    onSuccess: (duplicate) => {
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.stats() });
      toast.success(`Duplicated as "${duplicate.name}"`);
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to duplicate workflow');
    },
  });
}

export function useToggleStatus() {
  const queryClient = useQueryClient();

  return useMutation<Workflow, ApiError, { id: string; status: WorkflowStatus }>({
    mutationFn: ({ id, status }) => workflowsApi.toggleStatus(id, status),
    onSuccess: (workflow) => {
      queryClient.setQueryData(WORKFLOWS_QUERY_KEYS.detail(workflow.id), workflow);
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.lists() });
      queryClient.invalidateQueries({ queryKey: WORKFLOWS_QUERY_KEYS.stats() });
      toast.success(`Workflow status changed to ${workflow.status}`);
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to toggle status');
    },
  });
}
