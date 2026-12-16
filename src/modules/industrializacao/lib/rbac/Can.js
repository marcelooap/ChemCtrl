import { Fragment as _Fragment, jsx as _jsx } from "react/jsx-runtime";
import React from 'react';
import { usePermissions } from '@industrializacao/lib/rbac/PermissionProvider';
/**
 * Declarative UI gate.
 * @example <Can permission="recipes.edit"><Button>Edit</Button></Can>
 * @example <Can anyOf={['recipes.edit','recipes.approve']}>...</Can>
 */
export function Can({ permission, anyOf, allOf, resource, action = 'view', fallback = null, children, }) {
    const { hasPermission, hasAnyPermission, hasAllPermissions, can } = usePermissions();
    let allowed = false;
    if (permission)
        allowed = hasPermission(permission);
    else if (anyOf)
        allowed = hasAnyPermission(anyOf);
    else if (allOf)
        allowed = hasAllPermissions(allOf);
    else if (resource)
        allowed = can(resource, action);
    if (!allowed)
        return fallback;
    return _jsx(_Fragment, { children: children });
}
export default Can;
