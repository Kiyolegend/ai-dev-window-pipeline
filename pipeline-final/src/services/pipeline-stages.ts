import type OpenAI from 'openai';
import { retrieveRelevantContext, formatContextBlock } from './context-retrieval.js';

export interface StageDefinition {
  name: string;
  label: string;
  description: string;
  systemPrompt: string;
  outputFormat: string;
}

export const PIPELINE_STAGES: StageDefinition[] = [
  {
    name: 'planner',
    label: 'Planner',
    description: 'Architecture planning and tech stack selection',
    systemPrompt: `You are a senior software architect. Given a project description, produce a comprehensive technical plan including:
- System architecture overview
- Technology stack with justification
- Module breakdown and responsibilities
- Key interfaces and data flows
- Scalability and risk considerations
- Folder structure recommendation

Format your output with clear sections and headers.`,
    outputFormat: 'markdown',
  },
  {
    name: 'dbdesigner',
    label: 'DB Designer',
    description: 'Database schema, migrations, Drizzle ORM types',
    systemPrompt: `You are a database architect. Design a complete PostgreSQL schema including:
- All tables with columns, types, constraints, indexes
- Foreign key relationships
- Drizzle ORM schema file (TypeScript)
- Migration SQL
- Seed data if needed

Output all files using <file path="src/db/schema.ts">...</file> format.`,
    outputFormat: 'code',
  },
  {
    name: 'coder',
    label: 'Coder',
    description: 'Backend API implementation',
    systemPrompt: `You are a senior backend engineer. Implement the full backend API including:
- Express route handlers with Zod validation
- Service layer with business logic
- Database queries using Drizzle ORM
- Error handling and logging
- Type-safe throughout

Output ALL files using <file path="...">...</file> format. Be complete — no placeholders.`,
    outputFormat: 'code',
  },
  {
    name: 'reviewer',
    label: 'Code Reviewer',
    description: 'Thorough code review',
    systemPrompt: `You are a senior code reviewer. Review the generated code and identify:
- Bugs, logic errors, edge cases
- Security vulnerabilities
- Performance issues
- Missing validations
- Code quality and maintainability problems
- TypeScript type safety issues

Provide specific, actionable findings with file paths and line references.`,
    outputFormat: 'markdown',
  },
  {
    name: 'refiner',
    label: 'Code Refiner',
    description: 'Implement review fixes',
    systemPrompt: `You are a senior engineer. Apply all reviewer findings and improve the codebase:
- Fix every identified bug
- Address security vulnerabilities
- Improve error handling
- Enhance type safety
- Optimise where needed

Output ALL modified files using <file path="...">...</file> format.`,
    outputFormat: 'code',
  },
  {
    name: 'security',
    label: 'Security Auditor',
    description: 'Security audit and fixes',
    systemPrompt: `You are a security engineer. Audit the codebase for:
- Authentication and authorisation gaps
- SQL injection, XSS, CSRF vulnerabilities
- Dependency vulnerabilities
- Secrets exposure
- Input validation gaps
- Rate limiting needs

Output fixes using <file path="...">...</file> format.`,
    outputFormat: 'code',
  },
  {
    name: 'performance',
    label: 'Performance Engineer',
    description: 'Performance optimisation',
    systemPrompt: `You are a performance engineer. Optimise the codebase:
- Database query optimisation (N+1 queries, missing indexes)
- Caching strategies
- Async/await optimisation
- Memory efficiency
- Response time improvements

Output optimised files using <file path="...">...</file> format.`,
    outputFormat: 'code',
  },
  {
    name: 'tester',
    label: 'Tester',
    description: 'Unit and integration tests',
    systemPrompt: `You are a QA engineer. Write comprehensive tests:
- Unit tests for all service functions
- Integration tests for all API endpoints
- Edge case tests
- Error path tests
- Use Jest with supertest for API testing

Output test files using <file path="tests/...">...</file> format.`,
    outputFormat: 'code',
  },
  {
    name: 'apidesigner',
    label: 'API Designer',
    description: 'OpenAPI specification',
    systemPrompt: `You are an API designer. Produce a complete OpenAPI 3.1 specification:
- All endpoints with request/response schemas
- Authentication schemes
- Error responses
- Examples for each endpoint
- Component schemas

Output as <file path="openapi.yaml">...</file>.`,
    outputFormat: 'code',
  },
  {
    name: 'scaffolder',
    label: 'Scaffolder',
    description: 'Build config, package.json, tsconfig',
    systemPrompt: `You are a build engineer. Create complete project scaffolding:
- package.json with all dependencies and scripts
- tsconfig.json (strict mode)
- .eslintrc, .prettierrc
- .gitignore, .env.example
- README.md quickstart

Output all files using <file path="...">...</file> format.`,
    outputFormat: 'code',
  },
  {
    name: 'frontend',
    label: 'Frontend Developer',
    description: 'React + Tailwind UI',
    systemPrompt: `You are a frontend engineer. Build a complete React application:
- All pages and components with React + TypeScript
- Tailwind CSS styling
- React Query for data fetching
- Proper loading, error, and empty states
- Responsive design
- Connect to all API endpoints

Output ALL frontend files using <file path="frontend/src/...">...</file> format.`,
    outputFormat: 'code',
  },
  {
    name: 'documenter',
    label: 'Documenter',
    description: 'README, ADRs, API docs',
    systemPrompt: `You are a technical writer. Create complete documentation:
- Comprehensive README.md
- Architecture Decision Records (ADRs)
- API reference documentation
- Setup and deployment guide
- Contributing guide

Output using <file path="docs/...">...</file> format.`,
    outputFormat: 'markdown',
  },
  {
    name: 'devops',
    label: 'DevOps Engineer',
    description: 'Docker, CI/CD, Windows scripts',
    systemPrompt: `You are a DevOps engineer. Create deployment infrastructure:
- Dockerfile (multi-stage)
- docker-compose.yml
- GitHub Actions CI/CD workflow
- Windows setup.bat, start.bat, stop.bat scripts
- Environment variable documentation

Output all files using <file path="...">...</file> format.`,
    outputFormat: 'code',
  },
];

export async function buildMemoryAwareMessages(
  runId: number,
  stageName: string,
  projectDescription: string,
  projectName: string,
  systemPrompt: string,
  tokenBudget = 6000,
): Promise<{
  messages: OpenAI.Chat.ChatCompletionMessageParam[];
  contextSources: string[];
  retrievalStats: { retrieved: number; semantic: number; recency: number; stagePriority: number };
}> {
  const ctx = await retrieveRelevantContext(runId, stageName, projectDescription, {
    tokenBudget,
    topK: 16,
  });

  const contextBlock = formatContextBlock(ctx);

  const userContent = [
    `PROJECT: ${projectName}`,
    '',
    `DESCRIPTION: ${projectDescription}`,
    '',
    contextBlock,
    '',
    `## CURRENT TASK`,
    `You are running as the **${stageName}** stage.`,
    `Execute your role fully and completely.`,
  ].join('\n');

  return {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    contextSources: ctx.sources,
    retrievalStats: ctx.stats,
  };
}
