import { apiClient } from '@/api/axios';
import type { ApiResponse, ExecutionResult, ExecutionSummary, RunWorkflowRequest } from '@workflow-builder/shared';

export const executionsApi = {
  run: async (request: RunWorkflowRequest): Promise<ExecutionResult> => {
    const response = await apiClient.post<ApiResponse<ExecutionResult>>('/executions/run', request);
    return response.data.data;
  },

  list: async (workflowId: string): Promise<ExecutionSummary[]> => {
    const response = await apiClient.get<ApiResponse<ExecutionSummary[]>>(`/executions/workflow/${workflowId}`);
    return response.data.data;
  },

  get: async (id: string): Promise<ExecutionResult> => {
    const response = await apiClient.get<ApiResponse<ExecutionResult>>(`/executions/${id}`);
    return response.data.data;
  },

  remove: async (id: string): Promise<void> => {
    await apiClient.delete(`/executions/${id}`);
  },
};
