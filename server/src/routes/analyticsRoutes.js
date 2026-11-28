import express from 'express';
import { getStats, getLeaderboard, getPartners, getResolvers, getDepartments, getDashboardStats } from '../controllers/analyticsController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.get('/dashboard', protect, getDashboardStats);
router.get('/stats', getStats);
router.get('/leaderboard', getLeaderboard);
router.get('/partners', getPartners);
router.get('/resolvers', getResolvers);
router.get('/departments', getDepartments);

export default router;
