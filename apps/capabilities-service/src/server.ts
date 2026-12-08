// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * SynapseDX Tier-2 capabilities service.
 *
 * The public boundary is the gateway; this process exposes:
 * - datasets/records/publication/events (Tier-1 Base + LDS + Queue/Stream)
 * - identity adapter (Tier-1 IAM), AI (Tier-1 Inference), jobs (Tier-1 workflow)
 * - audit/usage projections (Tier-1 IAM + Base)
 * - health/readiness with per-dependency status
 */
import express from 'express';
import { ServiceConfig, loadConfig } from './config';
import { correlationMiddleware, corsMiddleware, errorMiddleware, notFoundMiddleware, securityMiddleware } from './http';
import { registerAiRoutes } from './routes/ai';
import { registerApprovalRoutes } from './routes/approvals';
import { registerPlanRoutes } from './routes/plans';
import { registerAuditRoutes } from './routes/audit';
import { registerAuthRoutes } from './routes/auth';
import { registerDatasetRoutes } from './routes/datasets';
import { registerEventRoutes } from './routes/events';
import { registerEventStreamRoutes } from './routes/event-stream';
import { registerTelemetryRoutes } from './routes/telemetry';
import { registerHealthRoutes, registerCapabilityAdvertisement } from './routes/health';
import { registerJobRoutes } from './routes/jobs';
import { registerManagementRoutes } from './routes/management';
import { registerRecordRoutes } from './routes/records';
import { registerSpatialRecordRoutes } from './routes/spatial';
import { registerTabularFileRoutes } from './routes/tabular-files';
import { registerFileRoutes } from './routes/files';
import { registerPersonalParaRoutes } from './routes/para-personal';
import { registerGeoRoutes } from './routes/geo';
import { registerSecurityRoutes } from './routes/security';
import { registerNotificationRoutes } from './routes/notifications';
import { registerOptimizationRoutes } from './routes/optimization';
import { registerCollaborationRoutes } from './routes/collaboration';
import { registerSosResponseRoutes } from './routes/sos-response';
import { registerChatRoutes } from './routes/chat';
import { registerThreadRoutes, startThreadMediaCleanup } from './routes/threads';
import { registerPeopleProcessRoutes } from './routes/people-process';
import { registerDataInsightRoutes } from './routes/data-insights';
import { registerIntelligenceRoutes } from './routes/intelligence';
import { registerKnowledgeRoutes } from './routes/knowledge';
import { registerHazardRoutes } from './routes/hazards';
import { registerWarehouseRoutes } from './routes/warehouse';
import { registerWorkspacePluginRoutes } from './routes/workspace-plugins';
import { registerWorkflowArtifactRoutes } from './routes/workflow-artifacts';
import { registerSignatureRoutes } from './routes/signatures';
import { registerDssDecisionRoutes } from './routes/dss-decisions';
import { registerHpdiRoutes } from './routes/hpdi';
import { startKttvScheduleProvisioning } from './kttv-schedule';

export function createServer(config: ServiceConfig = loadConfig()): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(corsMiddleware(config));
  app.use(securityMiddleware());
  app.use(correlationMiddleware());
  const jsonParser = express.json({ limit: '2mb' });
  app.use((req, res, next) => {
    // File content is raw bytes for every content type (GeoJSON/CSV included);
    // the route installs express.raw itself.
    if ((req.method === 'POST' && /^\/v1\/capabilities\/threads\/(city|sos)\/uploads$/.test(req.path)) || (req.method === 'PUT' && /^\/v1\/capabilities\/(?:files|para\/personal\/files)\/[^/]+\/content$/.test(req.path)) || (req.method === 'POST' && /^\/v1\/capabilities\/workspaces\/installed\/[^/]+\/widgets\/[^/]+\/upload$/.test(req.path))) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  registerCapabilityAdvertisement(app, config);
  registerHealthRoutes(app, config);
  registerAuthRoutes(app, config);
  registerManagementRoutes(app, config);
  registerApprovalRoutes(app, config);
  registerPlanRoutes(app, config);
  registerDatasetRoutes(app, config);
  registerSpatialRecordRoutes(app, config);
  registerRecordRoutes(app, config);
  registerEventRoutes(app, config);
  registerEventStreamRoutes(app, config);
  registerTelemetryRoutes(app, config);
  registerAiRoutes(app, config);
  registerJobRoutes(app, config);
  registerAuditRoutes(app, config);
  registerFileRoutes(app, config);
  registerPersonalParaRoutes(app, config);
  registerTabularFileRoutes(app, config);
  registerNotificationRoutes(app, config);
  registerOptimizationRoutes(app, config);
  registerGeoRoutes(app, config);
  registerSecurityRoutes(app, config);
  registerCollaborationRoutes(app, config);
  registerChatRoutes(app, config);
  registerSosResponseRoutes(app, config);
  registerThreadRoutes(app, config);
  registerPeopleProcessRoutes(app, config);
  const { askPara, lookupAssistantPara } = registerDataInsightRoutes(app, config);
  registerIntelligenceRoutes(app, config, askPara, lookupAssistantPara);
  registerKnowledgeRoutes(app, config);
  registerHazardRoutes(app, config);
  registerWarehouseRoutes(app, config);
  registerWorkspacePluginRoutes(app, config);
  registerWorkflowArtifactRoutes(app, config);
  registerSignatureRoutes(app, config);
  registerHpdiRoutes(app, config);
  registerDssDecisionRoutes(app, config);

  app.use(notFoundMiddleware());
  app.use(errorMiddleware());
  return app;
}

if (require.main === module) {
  const config = loadConfig();
  const app = createServer(config);
  app.listen(config.port, () => {
    console.log(`[synapsedx] Tier-2 capabilities listening on :${config.port}; Tier-1=${config.tier1BaseUrl}; auth=${config.authMode}`);
    startKttvScheduleProvisioning(config);
    startThreadMediaCleanup(config);
  });
}
