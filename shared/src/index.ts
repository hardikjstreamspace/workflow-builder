// ============================================================
// Shared types for Workflow Builder
// Used by both client and server packages
// ============================================================

// ---- Base Types ----
export interface Timestamps {
  createdAt: string;
  updatedAt: string;
}

// ---- User Types ----
export interface User extends Timestamps {
  id: string;
  email: string;
  name: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  name: string;
}

export interface AuthResponse {
  user: User;
  tokens: AuthTokens;
}

// ---- Workflow Types ----
export type WorkflowStatus = 'active' | 'inactive' | 'draft';

export interface WorkflowNodePosition {
  x: number;
  y: number;
}

export interface WorkflowNodeData {
  label: string;
  type: string;
  icon?: string;
  config: Record<string, unknown>;
  description?: string;
  [key: string]: unknown;
}

export interface WorkflowNode {
  id: string;
  type: string;
  position: WorkflowNodePosition;
  data: WorkflowNodeData;
  width?: number;
  height?: number;
  selected?: boolean;
  dragging?: boolean;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
  animated?: boolean;
  label?: string;
}

export interface WorkflowViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface WorkflowSettings {
  executionOrder?: 'sequential' | 'parallel';
  timezone?: string;
  errorHandling?: 'stop' | 'continue';
  retryOnFail?: boolean;
  maxRetries?: number;
}

export interface Workflow extends Timestamps {
  id: string;
  name: string;
  description: string;
  status: WorkflowStatus;
  tags: string[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  viewport: WorkflowViewport;
  settings: WorkflowSettings;
  /** Pinned node outputs (n8n "pin data"), keyed by node id. */
  pinData?: Record<string, import('./execution').ExecutionItem[]>;
  version: number;
  owner: string;
}

export interface WorkflowVersion {
  id: string;
  workflowId: string;
  version: number;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  viewport: WorkflowViewport;
  settings: WorkflowSettings;
  createdAt: string;
}

// ---- Create / Update DTOs ----
export interface CreateWorkflowRequest {
  name: string;
  description?: string;
  tags?: string[];
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
  viewport?: WorkflowViewport;
  settings?: WorkflowSettings;
  pinData?: Record<string, import('./execution').ExecutionItem[]>;
}

export interface UpdateWorkflowRequest {
  name?: string;
  description?: string;
  status?: WorkflowStatus;
  tags?: string[];
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
  viewport?: WorkflowViewport;
  settings?: WorkflowSettings;
  pinData?: Record<string, import('./execution').ExecutionItem[]>;
}

// ---- Node Type Definitions ----
export * from './node-schema';
export * from './node-catalog';
export * from './execution';

// ---- API Response Types ----
export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
  meta?: PaginationMeta;
  errors?: ApiFieldError[];
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface ApiFieldError {
  field: string;
  message: string;
}

// ---- Query Parameters ----
export interface WorkflowListQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: WorkflowStatus;
  tags?: string[];
  sortBy?: 'name' | 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
}

// ---- Health ----
export interface HealthStatus {
  status: 'ok' | 'degraded' | 'down';
  mongodb: 'connected' | 'disconnected';
  redis: 'connected' | 'disconnected';
  uptime: number;
  timestamp: string;
}

// ---- Dashboard Stats ----
export interface DashboardStats {
  totalWorkflows: number;
  activeWorkflows: number;
  inactiveWorkflows: number;
  draftWorkflows: number;
  recentWorkflows: Workflow[];
}
