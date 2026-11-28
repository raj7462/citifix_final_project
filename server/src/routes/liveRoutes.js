import express from 'express';
import { getSync, getNotifications } from '../controllers/liveController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.get('/sync', protect, getSync);
router.get('/notifications', protect, getNotifications);

export default router;
