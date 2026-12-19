import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import {
  createVendor,
  getReceivablesOverview,
  getTaxComplianceReport,
  getVendorLedgerDetails,
  listVendorsWithBalances,
  postVendorLedgerEntry,
  recordArReceipt,
  updatePdcStatus
} from '../services/financeService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/vendors',
  asyncHandler(async (req, res) => {
    const vendors = await listVendorsWithBalances(req.user.organization_id);
    res.json({ vendors });
  })
);

router.post(
  '/vendors',
  asyncHandler(async (req, res) => {
    const vendor = await createVendor(req.user.organization_id, req.user.id, req.body);
    res.status(201).json({ vendor });
  })
);

router.get(
  '/vendors/:id/ledger',
  asyncHandler(async (req, res) => {
    const data = await getVendorLedgerDetails(req.user.organization_id, Number(req.params.id));
    res.json(data);
  })
);

router.post(
  '/vendors/:id/ledger',
  asyncHandler(async (req, res) => {
    const data = await postVendorLedgerEntry(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      req.body
    );
    res.status(201).json(data);
  })
);

router.get(
  '/receivables',
  asyncHandler(async (req, res) => {
    const data = await getReceivablesOverview(req.user.organization_id);
    res.json(data);
  })
);

router.post(
  '/receivables/receipts',
  asyncHandler(async (req, res) => {
    const receipt = await recordArReceipt(req.user.organization_id, req.user.id, req.body);
    res.status(201).json({ receipt });
  })
);

router.post(
  '/receivables/receipts/:id/pdc',
  asyncHandler(async (req, res) => {
    const receipt = await updatePdcStatus(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      req.body.pdc_status
    );
    res.json({ receipt });
  })
);

router.get(
  '/tax/gst-report',
  asyncHandler(async (req, res) => {
    const report = await getTaxComplianceReport(req.user.organization_id);
    res.json(report);
  })
);

export default router;
