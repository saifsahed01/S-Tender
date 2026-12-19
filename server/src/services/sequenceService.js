import { DOC_PREFIXES } from './stateMachine.js';

export async function nextSequenceNumber(conn, organizationId, docType) {
  const yearNum = new Date().getFullYear();
  const prefix = DOC_PREFIXES[docType] || 'DOC';

  let [rows] = await conn.query(
    `SELECT id, prefix, last_number FROM document_sequences
     WHERE organization_id = ? AND doc_type = ? AND year_num = ? FOR UPDATE`,
    [organizationId, docType, yearNum]
  );

  if (!rows.length) {
    await conn.query(
      `INSERT IGNORE INTO document_sequences (organization_id, doc_type, prefix, year_num, last_number)
       VALUES (?, ?, ?, ?, 0)`,
      [organizationId, docType, prefix, yearNum]
    );
    [rows] = await conn.query(
      `SELECT id, prefix, last_number FROM document_sequences
       WHERE organization_id = ? AND doc_type = ? AND year_num = ? FOR UPDATE`,
      [organizationId, docType, yearNum]
    );
  }

  const nextNum = rows[0].last_number + 1;
  await conn.query(`UPDATE document_sequences SET last_number = ? WHERE id = ?`, [
    nextNum,
    rows[0].id
  ]);

  return `${rows[0].prefix}-${yearNum}-${String(nextNum).padStart(4, '0')}`;
}
