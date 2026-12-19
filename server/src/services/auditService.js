import { pool } from '../config/db.js';

export async function recordAudit(
  connOrPool,
  { organizationId, userId = null, entityType, entityId = null, action, beforeValue = null, afterValue = null, metadata = null }
) {
  const executor = connOrPool || pool;
  await executor.query(
    `INSERT INTO audit_logs (organization_id, user_id, entity_type, entity_id, action, before_value, after_value, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      userId,
      entityType,
      entityId,
      action,
      beforeValue ? JSON.stringify(beforeValue) : null,
      afterValue ? JSON.stringify(afterValue) : null,
      metadata ? JSON.stringify(metadata) : null
    ]
  );
}
