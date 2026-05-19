import { Router } from 'express';
import healthRouter from './health.js';
import settingsRouter from './settings.js';
import runsRouter from './runs.js';
import pipelineRouter from './pipeline.js';
import executeRouter from './execute.js';
import chatRouter from './chat.js';
import memoryRouter from './memory.js';
import validationRouter from './validation.js';

const router = Router();

router.use(healthRouter);
router.use(settingsRouter);
router.use(runsRouter);
router.use(pipelineRouter);
router.use(executeRouter);
router.use(chatRouter);
router.use(memoryRouter);
router.use(validationRouter);

export default router;
