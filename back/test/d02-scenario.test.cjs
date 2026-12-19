const test = require('node:test');
const assert = require('node:assert/strict');
const { simulate } = require('@destraba/shared');
const { norteFixture } = require('@destraba/shared/dist/fixtures/norte');

function delayed() {
  const { input, steel, paint, express } = norteFixture();
  return { ...input, constraints: [steel, paint], intervention: express };
}

for (const [name, ids, expedite, end, delay, risk, cost, total, uf, benefit] of [
  ['base', [], false, '2026-12-21', 0, '0', '0', '0', '0.00', '0'],
  ['paint', ['paint'], false, '2026-12-21', 0, '0', '0', '0', '0.00', '0'],
  ['steel', ['steel'], false, '2026-12-24', 3, '3600000', '0', '3600000', '90.00', '0'],
  ['both', ['steel', 'paint'], false, '2026-12-24', 3, '3600000', '0', '3600000', '90.00', '0'],
  ['express', ['steel'], true, '2026-12-22', 1, '1200000', '400000', '1600000', '40.00', '2000000'],
]) {
  test('PLAN §2: ' + name, () => {
    const input = delayed();
    input.constraints = input.constraints.filter(c => ids.includes(c.id));
    if (!expedite) delete input.intervention;
    const result = simulate(input);
    assert.equal(result.status, 'FORECAST');
    assert.equal(result.endExclusive, end);
    assert.equal(result.forecast.endExclusive, end);
    assert.equal(result.delayDays, delay);
    assert.equal(result.riskClp, risk);
    assert.equal(result.interventionClp, cost);
    assert.equal(result.totalClp, total);
    assert.equal(result.totalUf, uf);
    assert.equal(result.projectedBenefitClp, benefit);
    assert.equal(result.baseline.endExclusive, '2026-12-21');
    assert.equal(result.current.endExclusive, '2026-12-21');
  });
}

test('express compares the same no-action forecast and explains the dependency chain', () => {
  const result = simulate(delayed());
  assert.equal(result.withoutAction.totalClp, '3600000');
  assert.equal(result.withoutAction.endExclusive, '2026-12-24');
  assert.equal(result.recoveredDays, 2);
  assert.equal(result.riskUf, '30.00');
  assert.equal(result.interventionUf, '10.00');
  assert.equal(result.projectedBenefitUf, '50.00');
  const [, b, c, d] = result.forecast.tasks;
  assert.equal(b.earlyStart, '2026-12-17');
  assert.deepEqual(b.bindingConstraintIds, ['steel']);
  assert.deepEqual(b.startReasons, ['CONSTRAINT']);
  assert.equal(c.earlyStart, '2026-12-18');
  assert.deepEqual(d.blockingPredecessors, ['B']);
  assert.deepEqual(d.startReasons, ['PREDECESSOR']);
});

test('moving a bound does not promise recovery when the other path still blocks delivery', () => {
  const input = delayed();
  input.constraints[1].earliestStart = '2026-12-21';
  const result = simulate(input);
  assert.equal(result.endExclusive, '2026-12-24');
  assert.equal(result.recoveredDays, 0);
  assert.equal(result.totalClp, '4000000');
  assert.equal(result.projectedBenefitClp, '-400000');
  assert.equal(result.projectedBenefitUf, '-10.00');
});

test('multiple reports set a maximum, never add days or move an untargeted bound', () => {
  const input = delayed();
  input.constraints.push({ ...input.constraints[0], id: 'second', earliestStart: '2026-12-18' });
  const result = simulate(input);
  assert.equal(result.withoutAction.totalClp, '3600000');
  assert.equal(result.recoveredDays, 1);
  assert.deepEqual(result.forecast.tasks[1].bindingConstraintIds, ['second']);
});

test('the current plan can finish before baseline without creating negative exposure', () => {
  const { input } = norteFixture();
  input.current.tasks[1].durationDays = 1;
  const result = simulate(input);
  assert.equal(result.endExclusive, '2026-12-19');
  assert.equal(result.delayDays, 0);
  assert.equal(result.totalClp, '0');
});

test('negative benefits and very large exact CLP survive JSON serialization', () => {
  const input = delayed();
  input.siteFixedDailyClp = '9007199254740993';
  input.intervention.costClp = '18014398509481987';
  const result = JSON.parse(JSON.stringify(simulate(input)));
  assert.equal(result.totalClp, '27021597764222980');
  assert.equal(result.projectedBenefitClp, '-1');
});

test('valuation uses only the supplied rate for that date, and snapshots its source', () => {
  const input = delayed();
  const result = simulate(input);
  input.ufRate.source = 'Edited';
  assert.equal(result.assumptions.ufRate.source, 'Ficticia');
  assert.equal(result.assumptions.costVersion, 1);
  assert.equal(result.assumptions.currentVersion, 2);
  input.valuationDate = '2026-12-17';
  for (const ufRate of [input.ufRate, null, undefined]) {
    const next = simulate({ ...input, ufRate });
    assert.equal(next.totalClp, '1600000');
    assert.equal(next.ufStatus, 'PENDING');
    assert.equal(next.assumptions.ufRate, null);
    assert.deepEqual([next.totalUf, next.riskUf, next.interventionUf, next.projectedBenefitUf],
      [null, null, null, null]);
  }
});

test('approved freight counts once after verification and actual delivery, including retries', () => {
  const input = delayed();
  delete input.intervention;
  input.constraints[0].state = 'VERIFIED';
  input.current.version++;
  input.current.tasks[1].progress = { actualStart: '2026-12-17', statusDate: '2026-12-17', remainingDays: 4 };
  input.valuationDate = '2026-12-17';
  const cost = { decisionId: 'freight', version: 1, costClp: '400000' };
  input.approvedCosts.push(cost, { ...cost });
  const result = simulate(input);
  assert.equal(result.endExclusive, '2026-12-22');
  assert.equal(result.totalClp, '1600000');
  assert.equal(result.totalUf, null);
  input.approvedCosts = [{ ...cost, version: 2, actualCostClp: '387000' }];
  assert.equal(simulate(input).totalClp, '1587000');
});

test('a new option includes previous approved costs on both sides of the comparison', () => {
  const input = delayed();
  input.approvedCosts.push({ decisionId: 'prior', version: 1, costClp: '5000' });
  const result = simulate(input);
  assert.equal(result.interventionClp, '405000');
  assert.equal(result.withoutAction.totalClp, '3605000');
  assert.equal(result.projectedBenefitClp, '2000000');
});

test('absolute dates persist until verification, with unassigned reports outside the forecast', () => {
  const { input, steel, paint } = norteFixture();
  input.constraints.push(steel, { ...paint, wbs: null, earliestStart: null });
  for (const state of ['OPEN', 'ASSIGNED', 'RESOLVED', 'VERIFIED']) {
    steel.state = state;
    const result = simulate(input);
    assert.equal(result.delayDays, state === 'VERIFIED' ? 0 : 3);
    assert.deepEqual(result.unmodeledConstraintIds, ['paint']);
  }
});

test('undated hard gates suppress the whole forecast and dated gates cannot be bought off', () => {
  const { input, steel, express } = norteFixture();
  input.constraints.push({ ...steel, isHardGate: true, earliestStart: null });
  const blocked = simulate(input);
  assert.equal(blocked.status, 'BLOCKED');
  assert.deepEqual(blocked.blockedBy, ['steel']);
  assert.equal(blocked.forecast, null);
  assert.equal(blocked.totalClp, null);
  assert.equal(blocked.endExclusive, null);
  input.constraints[0].earliestStart = '2026-12-19';
  assert.equal(simulate(input).delayDays, 3);
  assert.throws(() => simulate({ ...input, intervention: express }), RangeError);
});

test('recovery is relative to the cited version, bounded by current plan and actual work', () => {
  const input = delayed();
  input.constraints[0].planVersion = 1;
  input.current.tasks[1].earliestStart = '2026-12-18';
  assert.equal(simulate(input).recoveredDays, 1);
  input.current.tasks[1].progress = { actualStart: '2026-12-16', actualEndExclusive: '2026-12-20' };
  assert.throws(() => simulate(input), RangeError);
  delete input.intervention;
  assert.equal(simulate(input).endExclusive, '2026-12-21');
});

test('zero and full recovery are valid, including an option more expensive than waiting', () => {
  const input = delayed();
  input.intervention.recoverDays = 0;
  assert.equal(simulate(input).recoveredDays, 0);
  input.intervention.recoverDays = 3;
  input.intervention.costClp = '4100000';
  const result = simulate(input);
  assert.equal(result.recoveredDays, 3);
  assert.equal(result.projectedBenefitClp, '-500000');
});

test('simulation is reproducible after reordering inputs and replaying identical records', () => {
  const input = delayed();
  const before = structuredClone(input);
  const first = simulate(input);
  assert.deepEqual(input, before);
  input.constraints.reverse();
  input.constraints.push({ ...input.constraints[0] });
  input.current.tasks.reverse();
  input.baseline.tasks.reverse();
  assert.equal(JSON.stringify(simulate(input)), JSON.stringify(first));
});

for (const [name, invalidate] of [
  ['negative recovery', i => i.intervention.recoverDays = -1],
  ['fractional recovery', i => i.intervention.recoverDays = 0.5],
  ['recovering more than the slip', i => i.intervention.recoverDays = 4],
  ['missing intervention target', i => i.intervention.constraintId = 'unknown'],
  ['verified target', i => i.constraints[0].state = 'VERIFIED'],
  ['unknown WBS', i => i.constraints[1].wbs = 'X'],
  ['mismatched project', i => i.current.projectId = 'other'],
  ['foreign constraint', i => i.constraints[0].projectId = 'other'],
  ['missing referenced version for recovery', i => i.current.version = 3],
  ['negative option cost', i => i.intervention.costClp = '-5'],
  ['nonpositive UF price', i => i.ufRate.clpPerUf = '0'],
  ['missing daily cost', i => i.siteFixedDailyClp = null],
  ['conflicting duplicate constraint', i => i.constraints.push({ ...i.constraints[0], state: 'VERIFIED' })],
  ['conflicting duplicate decision', i => i.approvedCosts.push(
    { decisionId: 'D', version: 1, costClp: '5' }, { decisionId: 'D', version: 1, costClp: '8' })],
]) {
  test('simulation rejects ' + name, () => {
    const input = delayed();
    invalidate(input);
    assert.throws(() => simulate(input), error => error instanceof RangeError || error.name === 'ZodError');
  });
}

test('one version cannot refer to two different plans, even if the finish happens to match', () => {
  const { input } = norteFixture();
  input.current = structuredClone(input.baseline);
  input.current.tasks.reverse();
  input.current.tasks[0].predecessors.reverse();
  assert.equal(simulate(input).delayDays, 0);
  input.current.tasks[1].durationDays++;
  assert.throws(() => simulate(input), RangeError);
});

test('a constraint cannot refer to a task that did not exist in the cited baseline', () => {
  const { input, steel } = norteFixture();
  input.current.tasks.push({ wbs: 'B2', durationDays: 1, predecessors: ['A'] });
  input.constraints.push({ ...steel, wbs: 'B2', planVersion: 1, earliestStart: '2027-01-01' });
  assert.throws(() => simulate(input), RangeError);
  input.constraints[0].planVersion = 2;
  assert.equal(simulate(input).totalClp, '14400000');
});
