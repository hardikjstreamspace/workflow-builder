import { apiClient } from '@/api/axios';
import type {
  ApiResponse,
  CreateWorkflowRequest,
  DashboardStats,
  PaginationMeta,
  UpdateWorkflowRequest,
  Workflow,
  WorkflowListQuery,
  WorkflowStatus,
  WorkflowVersion,
} from '@workflow-builder/shared';

export interface WorkflowListResult {
  workflows: Workflow[];
  meta: PaginationMeta;
}

export const workflowsApi = {
  getWorkflows: async (params?: WorkflowListQuery): Promise<WorkflowListResult> => {
    const response = await apiClient.get<ApiResponse<Workflow[]>>('/workflows', {
      params,
    });
    return {
      workflows: response.data.data,
      meta: response.data.meta || {
        page: params?.page ?? 1,
        limit: params?.limit ?? 10,
        total: response.data.data.length,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      },
    };
  },

  getWorkflow: async (id: string): Promise<Workflow> => {
    const response = await apiClient.get<ApiResponse<Workflow>>(`/workflows/${id}`);
    return response.data.data;
  },

  createWorkflow: async (data: CreateWorkflowRequest): Promise<Workflow> => {
    const response = await apiClient.post<ApiResponse<Workflow>>('/workflows', data);
    return response.data.data;
  },

  updateWorkflow: async (id: string, data: UpdateWorkflowRequest): Promise<Workflow> => {
    const response = await apiClient.put<ApiResponse<Workflow>>(`/workflows/${id}`, data);
    return response.data.data;
  },

  deleteWorkflow: async (id: string): Promise<void> => {
    await apiClient.delete(`/workflows/${id}`);
  },

  duplicateWorkflow: async (id: string): Promise<Workflow> => {
    const response = await apiClient.post<ApiResponse<Workflow>>(`/workflows/${id}/duplicate`);
    return response.data.data;
  },

  toggleStatus: async (id: string, status: WorkflowStatus): Promise<Workflow> => {
    const response = await apiClient.patch<ApiResponse<Workflow>>(`/workflows/${id}/status`, {
      status,
    });
    return response.data.data;
  },

  getVersions: async (id: string): Promise<WorkflowVersion[]> => {
    const response = await apiClient.get<ApiResponse<WorkflowVersion[]>>(`/workflows/${id}/versions`);
    return response.data.data;
  },

  getDashboardStats: async (): Promise<DashboardStats> => {
    const response = await apiClient.get<ApiResponse<DashboardStats>>('/workflows/dashboard/stats');
    return response.data.data;
  },
};
