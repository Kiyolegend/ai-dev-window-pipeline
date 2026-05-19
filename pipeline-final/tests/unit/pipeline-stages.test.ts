import { PIPELINE_STAGES } from '../../src/services/pipeline-stages.js';

describe('PIPELINE_STAGES', () => {
  it('contains exactly 13 stages', () => {
    expect(PIPELINE_STAGES).toHaveLength(13);
  });

  const expectedNames = [
    'planner', 'dbdesigner', 'coder', 'reviewer', 'refiner',
    'security', 'performance', 'tester', 'apidesigner',
    'scaffolder', 'frontend', 'documenter', 'devops',
  ];

  it('has all required stage names in order', () => {
    expect(PIPELINE_STAGES.map((s) => s.name)).toEqual(expectedNames);
  });

  it('every stage has a non-empty systemPrompt', () => {
    for (const stage of PIPELINE_STAGES) {
      expect(stage.systemPrompt.trim().length).toBeGreaterThan(50);
    }
  });

  it('every stage has a label and description', () => {
    for (const stage of PIPELINE_STAGES) {
      expect(stage.label).toBeTruthy();
      expect(stage.description).toBeTruthy();
    }
  });

  it('every stage has a valid outputFormat', () => {
    const valid = ['code', 'markdown'];
    for (const stage of PIPELINE_STAGES) {
      expect(valid).toContain(stage.outputFormat);
    }
  });

  it('code-generating stages use outputFormat "code"', () => {
    const codeStages = ['dbdesigner', 'coder', 'refiner', 'security', 'performance', 'tester', 'apidesigner', 'scaffolder', 'frontend', 'devops'];
    for (const name of codeStages) {
      const stage = PIPELINE_STAGES.find((s) => s.name === name)!;
      expect(stage.outputFormat).toBe('code');
    }
  });

  it('no two stages share the same name', () => {
    const names = PIPELINE_STAGES.map((s) => s.name);
    const unique = new Set(names);
    expect(unique.size).toBe(names.length);
  });
});
