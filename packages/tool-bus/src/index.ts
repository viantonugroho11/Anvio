// The policy layer moved to @anvio/core (T-006); re-exported for compatibility.
export {
  toolPolicySchema,
  mergeToolPolicies,
  decideToolCall,
  POLICY_LAYER_ORDER,
  type ToolPolicy,
  type PolicyLayer,
  type LayeredPolicy,
  type PolicyDecision,
} from '@anvio/core';
