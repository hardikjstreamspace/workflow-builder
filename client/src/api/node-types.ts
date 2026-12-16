import { apiClient } from '@/api/axios';
import type { ApiResponse, NodeTypeDefinition } from '@workflow-builder/shared';

export const nodeTypesApi = {
  getNodeTypes: async (): Promise<NodeTypeDefinition[]> => {
    const response = await apiClient.get<ApiResponse<NodeTypeDefinition[]>>('/node-types');
    return response.data.data;
  },

  getNodeType: async (type: string): Promise<NodeTypeDefinition> => {
    const response = await apiClient.get<ApiResponse<NodeTypeDefinition>>(`/node-types/${type}`);
    return response.data.data;
  },
};
