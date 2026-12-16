import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcryptjs';
import { Model } from 'mongoose';
import { AppModule } from './app.module';
import { User, UserDocument } from './modules/auth/schemas/user.schema';
import { Workflow, WorkflowDocument } from './modules/workflows/schemas/workflow.schema';
import { buildDefaultConfig, findNodeDefinition } from '@workflow-builder/shared';
import type { WorkflowEdge, WorkflowNode } from '@workflow-builder/shared';

async function seedDatabase(): Promise<void> {
  console.log('Starting NestJS database seeding...');

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  try {
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const workflowModel = app.get<Model<WorkflowDocument>>(getModelToken(Workflow.name));

    // 1. Create or retrieve demo user
    let demoUser = await userModel.findOne({ email: 'demo@workflow.com' });
    if (!demoUser) {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash('password123', salt);
      demoUser = new userModel({
        email: 'demo@workflow.com',
        password: hashedPassword,
        name: 'Demo User',
      });
      await demoUser.save();
      console.log('✅ Created demo user: demo@workflow.com / password123');
    } else {
      console.log('ℹ️ Demo user already exists: demo@workflow.com');
    }

    // 2. Clear previous seeded workflows for clean slate
    await workflowModel.deleteMany({ owner: demoUser._id });

    // Build a node from the shared catalog: schema defaults + overrides.
    const mk = (
      id: string,
      type: string,
      x: number,
      y: number,
      label: string,
      overrides: Record<string, unknown> = {},
    ): WorkflowNode => {
      const def = findNodeDefinition(type);
      if (!def) throw new Error(`Unknown node type in seed: ${type}`);
      return {
        id,
        type,
        position: { x, y },
        data: {
          label,
          type,
          icon: def.icon,
          description: def.description,
          config: { ...buildDefaultConfig(def.fields), ...overrides },
        },
      };
    };
    const edge = (source: string, target: string, sourceHandle?: string): WorkflowEdge => ({
      id: `e_${source}-${target}${sourceHandle ? `-${sourceHandle}` : ''}`,
      source,
      target,
      sourceHandle: sourceHandle ?? null,
      type: 'custom',
      animated: true,
    });

    // Workflow 1: Customer support chatbot (message channel)
    const supportNodes: WorkflowNode[] = [
      mk('start', 'start', 0, 150, 'Start'),
      mk('welcome', 'text-message', 300, 150, 'Welcome', { question: 'Hi! 👋 How can we help you today?' }),
      mk('menu', 'message-with-button', 600, 150, 'Main Menu', {
        question: 'Please choose an option:',
        slot: 'menu_choice',
        formate: {
          quick_replies: [
            { id: 'orders', title: 'Track my order', payload: 'orders' },
            { id: 'agent', title: 'Talk to an agent', payload: 'agent' },
          ],
        },
      }),
      mk('order-id', 'collect-input', 950, 0, 'Ask Order ID', { question: 'What is your order number?', add_slot: 'order_id' }),
      mk('lookup', 'api-condition', 1250, 0, 'Lookup Order', {
        url: 'https://api.example.com/orders/{{#order-id.order_id#}}',
        responseSlot: [{ id: 'status', key: 'data.status', value: 'order_status' }],
      }),
      mk('status', 'text-message', 1600, -60, 'Send Status', { question: 'Your order status is: {{#lookup.order_status#}}' }),
      mk('handoff', 'send-to-queue', 950, 300, 'Human Handoff', { teamId: 'support-team' }),
      mk('end', 'end-message', 1900, -60, 'End', { seconds: 0 }),
    ];
    const supportEdges: WorkflowEdge[] = [
      edge('start', 'welcome'),
      edge('welcome', 'menu'),
      edge('menu', 'order-id', 'formate.quick_replies:orders'),
      edge('menu', 'handoff', 'formate.quick_replies:agent'),
      edge('menu', 'welcome', 'fail-branch'),
      edge('order-id', 'lookup', 'source'),
      edge('lookup', 'status'),
      edge('lookup', 'handoff', 'fail-branch'),
      edge('status', 'end'),
    ];

    // Workflow 2: Voice IVR with business hours and DTMF menu
    const ivrNodes: WorkflowNode[] = [
      mk('start', 'start', 0, 150, 'Start'),
      mk('answer', 'answer-call', 250, 150, 'Answer Call'),
      mk('hours', 'time-validation', 500, 150, 'Within Hours?', { startTime: '09:00', endTime: '18:00' }),
      mk('menu', 'gather-dtmf', 800, 50, 'Main Menu', {
        question: 'Press 1 for billing, or 2 for support.',
        intentExtract: {
          intents: [
            { id: 'billing', name: 'Billing', digit: '1', intent: 'billing' },
            { id: 'support', name: 'Support', digit: '2', intent: 'support' },
          ],
        },
        validate: { on_failure: { retryCount: 2, say: 'Sorry, that was not a valid option.' } },
      }),
      mk('billing', 'transfer-to-queue', 1150, -50, 'Billing Queue', { teamId: 'billing' }),
      mk('support', 'transfer-to-queue', 1150, 150, 'Support Queue', { teamId: 'support' }),
      mk('closed', 'text-to-speak', 800, 350, 'Closed Message', { question: 'We are currently closed. Please call back during business hours.' }),
      mk('hangup', 'end-call', 1150, 400, 'Hang Up'),
    ];
    const ivrEdges: WorkflowEdge[] = [
      edge('start', 'answer'),
      edge('answer', 'hours'),
      edge('hours', 'menu', 'source'),
      edge('hours', 'closed', 'fail-branch'),
      edge('menu', 'billing', 'intentExtract.intents:billing'),
      edge('menu', 'support', 'intentExtract.intents:support'),
      edge('menu', 'hangup', 'fail-branch'),
      edge('billing', 'hangup', 'fail-branch'),
      edge('support', 'hangup', 'fail-branch'),
      edge('closed', 'hangup'),
    ];

    // Workflow 3: AI agent with intent routing and knowledge retrieval
    const aiNodes: WorkflowNode[] = [
      mk('start', 'start', 0, 150, 'Start'),
      mk('classify', 'intent-classifier', 300, 150, 'Classify Intent', {
        categories: [
          { id: 'faq', categoryName: 'FAQ', categoryInstruction: 'General product questions' },
          { id: 'claim', categoryName: 'Claim', categoryInstruction: 'Insurance claim requests' },
        ],
      }),
      mk('kb', 'knowledge-retrieval', 650, 0, 'Search Docs', {
        parameters: {
          query: '{{#sys.query#}}',
          retrievalType: 'hybrid',
          knowledgeBase: {
            hubProjectsFilter: { knowledgeSelectType: 'project', claimIds: ['product-docs'], pageIds: [], tags: [] },
            topK: 5,
            scoreThreshold: 0.5,
          },
        },
      }),
      mk('agent', 'smart-agent', 1000, 0, 'Answer With AI', {
        model: 'gpt-4o-mini',
        context: 'You are a helpful assistant. Use the retrieved context: {{#kb.result#}}',
      }),
      mk('claim', 'create-claim', 650, 300, 'File a Claim', {
        apiFilters: {
          PolicyNumber: '{{#sys.policy#}}',
          PolicyType: 'PersonalAuto',
          LossDate: '2026-01-01T10:00',
          LossType: 'AUTO',
          Description: '{{#sys.query#}}',
        },
      }),
      mk('done', 'end-message', 1350, 150, 'End'),
    ];
    const aiEdges: WorkflowEdge[] = [
      edge('start', 'classify'),
      edge('classify', 'kb', 'categories:faq'),
      edge('classify', 'claim', 'categories:claim'),
      edge('kb', 'agent'),
      edge('agent', 'done', 'source'),
      edge('claim', 'done'),
    ];

    const settings = { executionOrder: 'sequential' as const, timezone: 'UTC', errorHandling: 'stop' as const, retryOnFail: false, maxRetries: 1 };

    await workflowModel.create([
      {
        name: 'Customer Support Chatbot',
        description: 'Menu-driven support bot with order lookup and human handoff',
        status: 'active',
        tags: ['message', 'support', 'chatbot'],
        nodes: supportNodes,
        edges: supportEdges,
        viewport: { x: 0, y: 0, zoom: 0.8 },
        settings,
        version: 1,
        owner: demoUser._id,
      },
      {
        name: 'Voice IVR Routing',
        description: 'Answers calls, checks business hours and routes via a DTMF menu',
        status: 'active',
        tags: ['voice', 'ivr', 'routing'],
        nodes: ivrNodes,
        edges: ivrEdges,
        viewport: { x: 0, y: 0, zoom: 0.8 },
        settings,
        version: 1,
        owner: demoUser._id,
      },
      {
        name: 'AI Assistant With Knowledge Base',
        description: 'Classifies intent, answers FAQs from docs with an AI agent, or files a Guidewire claim',
        status: 'draft',
        tags: ['ai', 'knowledge', 'guidewire'],
        nodes: aiNodes,
        edges: aiEdges,
        viewport: { x: 0, y: 0, zoom: 0.8 },
        settings,
        version: 1,
        owner: demoUser._id,
      },
    ]);

    console.log('✅ Database seeded successfully with 3 sample workflows!');
  } catch (error) {
    console.error('❌ Error occurred during database seeding:', error);
    process.exit(1);
  } finally {
    await app.close();
    process.exit(0);
  }
}

void seedDatabase();
