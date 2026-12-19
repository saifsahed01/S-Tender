import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import {
  createProcurementList,
  detectDeficits,
  exportProcurementCsv,
  generateProcurementFromDeficit,
  listProcurementLists,
  receiveProcurementGrn,
  transitionProcurementState
} from '../services/procurementService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/deficits',
  asyncHandler(async (req, res) => {
    const tenderId = req.query.tender_id ? Number(req.query.tender_id) : null;
    const data = await detectDeficits(req.user.organization_id, tenderId);
    res.json(data);
  })
);

router.get(
  '/lists',
  asyncHandler(async (req, res) => {
    const lists = await listProcurementLists(req.user.organization_id);
    res.json({ procurement_lists: lists });
  })
);

router.post(
  '/lists',
  asyncHandler(async (req, res) => {
    const po = await createProcurementList(req.user.organization_id, req.user.id, req.body);
    res.status(201).json({ procurement: po });
  })
);

router.post(
  '/lists/generate-from-deficit',
  asyncHandler(async (req, res) => {
    const po = await generateProcurementFromDeficit(
      req.user.organization_id,
      req.user.id,
      req.body || {}
    );
    res.status(201).json({ procurement: po });
  })
);

router.post(
  '/lists/:id/transition',
  asyncHandler(async (req, res) => {
    const po = await transitionProcurementState(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      req.body.next_status
    );
    res.json({ procurement: po });
  })
);

router.post(
  '/lists/:id/receive',
  asyncHandler(async (req, res) => {
    const grn = await receiveProcurementGrn(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      req.body
    );
    res.status(201).json({ grn });
  })
);

router.get(
  '/lists/:id/export-csv',
  asyncHandler(async (req, res) => {
    const { po, csv } = await exportProcurementCsv(
      req.user.organization_id,
      Number(req.params.id)
    );
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${po.po_number}.csv"`);
    res.send(csv);
  })
);

export default router;
