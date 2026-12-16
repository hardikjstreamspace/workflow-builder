import {
  NODE_CATALOG,
  NODE_CATALOG_MAP,
  type NodeTypeDefinition,
} from '@workflow-builder/shared';

/** All node definitions (including hidden legacy ones), keyed by type. */
export const NODE_REGISTRY: Record<string, NodeTypeDefinition> = NODE_CATALOG_MAP;

/** Node definitions shown in the palette. */
export const NODE_TYPES_LIST: NodeTypeDefinition[] = NODE_CATALOG.filter((n) => !n.hidden);

export function getNodeDefinition(type: string): NodeTypeDefinition {
  const found = NODE_REGISTRY[type];
  if (found) return found;

  return {
    type,
    label: type.charAt(0).toUpperCase() + type.slice(1),
    description: 'Unknown node type',
    icon: 'Box',
    category: 'legacy',
    color: '#64748b',
    inputs: 1,
    outputs: 1,
    fields: [],
    errorHandling: false,
  };
}
