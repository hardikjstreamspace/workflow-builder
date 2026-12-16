import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import type {
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowViewport,
} from '@workflow-builder/shared';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import {
  useCreateWorkflow,
  useUpdateWorkflow,
  useWorkflow,
} from '@/features/workflows/hooks/use-workflows';
import { toast } from '@/components/ui/toast';

export function useEditor(workflowId?: string) {
  const navigate = useNavigate();
  const isNew = !workflowId || workflowId === 'new';

  const {
    data: remoteWorkflow,
    isLoading: isLoadingRemote,
    error: loadError,
  } = useWorkflow(isNew ? '' : workflowId);

  const createMutation = useCreateWorkflow();
  const updateMutation = useUpdateWorkflow();

  const isDirty = useEditorStore((state) => state.isDirty);
  const currentWorkflowId = useEditorStore((state) => state.workflowId);

  // Track the ID of the workflow loaded to prevent re-loading on query-cache updates
  const loadedWorkflowIdRef = React.useRef<string | null>(null);

  // Load workflow from remote API only once per workflowId
  React.useEffect(() => {
    if (isNew) {
      if (loadedWorkflowIdRef.current !== 'new') {
        useEditorStore.getState().resetWorkflow('new');
        loadedWorkflowIdRef.current = 'new';
      }
    } else if (remoteWorkflow && loadedWorkflowIdRef.current !== remoteWorkflow.id) {
      useEditorStore.getState().loadWorkflow(remoteWorkflow);
      loadedWorkflowIdRef.current = remoteWorkflow.id;
    }
  }, [remoteWorkflow, isNew, workflowId]);

  // Construct request payload directly from the store state
  const buildPayload = React.useCallback(() => {
    const state = useEditorStore.getState();

    const nodes: WorkflowNode[] = state.nodes.map((n) => ({
      id: n.id,
      type: n.type || 'custom',
      position: { x: n.position.x, y: n.position.y },
      data: {
        label: n.data.label,
        type: n.data.type,
        icon: n.data.icon,
        description: n.data.description,
        config: n.data.config || {},
      },
    }));

    const edges: WorkflowEdge[] = state.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      type: e.type,
      animated: e.animated ?? true,
      label: typeof e.label === 'string' ? e.label : undefined,
    }));

    const viewport: WorkflowViewport = {
      x: state.viewport.x,
      y: state.viewport.y,
      zoom: state.viewport.zoom,
    };

    return {
      name: state.workflowName,
      description: state.workflowDescription,
      status: state.workflowStatus,
      tags: state.workflowTags,
      nodes,
      edges,
      viewport,
      pinData: state.pinData,
      settings: {
        executionOrder: 'sequential' as const,
        errorHandling: 'stop' as const,
      },
    };
  }, []);

  const save = React.useCallback(
    async (showNotification = true): Promise<Workflow | null> => {
      try {
        const payload = buildPayload();
        const state = useEditorStore.getState();

        if (isNew) {
          const created = await createMutation.mutateAsync(payload);
          state.markSaved();
          loadedWorkflowIdRef.current = created.id;
          navigate(`/workflows/${created.id}/edit`, { replace: true });
          return created;
        }

        if (state.workflowId && state.workflowId !== 'new') {
          const updated = await updateMutation.mutateAsync({
            id: state.workflowId,
            data: payload,
          });
          state.markSaved();
          if (showNotification) {
            toast.success('Workflow saved');
          }
          return updated;
        }
        return null;
      } catch {
        return null;
      }
    },
    [buildPayload, isNew, createMutation, updateMutation, navigate]
  );

  // Autosave when dirty (debounced)
  React.useEffect(() => {
    if (!isDirty || isNew || !currentWorkflowId || currentWorkflowId === 'new') {
      return;
    }

    const timer = setTimeout(() => {
      save(false);
    }, 4000);

    return () => clearTimeout(timer);
  }, [isDirty, isNew, currentWorkflowId, save]);

  // Alert user before unload if dirty
  React.useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useEditorStore.getState().isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  return {
    workflow: remoteWorkflow,
    isLoading: isLoadingRemote,
    isSaving: createMutation.isPending || updateMutation.isPending,
    isDirty,
    loadError,
    save,
  };
}
