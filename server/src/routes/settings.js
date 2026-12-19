import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { recordAudit } from '../services/auditService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/organization',
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query(`SELECT * FROM organizations WHERE id = ?`, [
      req.user.organization_id
    ]);
    res.json({ organization: rows[0] });
  })
);

router.put(
  '/organization',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const [beforeRows] = await pool.query(`SELECT * FROM organizations WHERE id = ?`, [orgId]);
    const before = beforeRows[0];

    const fields = [
      'name',
      'tagline',
      'address',
      'phone',
      'email',
      'website',
      'tax_id',
      'brand_color',
      'accent_color',
      'currency_code',
      'currency_symbol',
      'default_terms',
      'footer_note'
    ];

    const updates = [];
    const values = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        values.push(req.body[f]);
      }
    }

    if (updates.length > 0) {
      values.push(orgId);
      await pool.query(`UPDATE organizations SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    const [afterRows] = await pool.query(`SELECT * FROM organizations WHERE id = ?`, [orgId]);
    await recordAudit(pool, {
      organizationId: orgId,
      userId: req.user.id,
      entityType: 'ORGANIZATION',
      entityId: orgId,
      action: 'UPDATE_BRANDING',
      beforeValue: before,
      afterValue: afterRows[0]
    });

    res.json({ organization: afterRows[0] });
  })
);

export default router;
