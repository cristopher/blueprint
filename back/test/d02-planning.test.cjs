const test = require('node:test');
const assert = require('node:assert/strict');
const { schedule } = require('@destraba/shared');
const { norteFixture } = require('@destraba/shared/dist/fixtures/norte');

const plan = () => norteFixture().input.current;
const task = (result, wbs) => result.tasks.find(row => row.wbs === wbs);

test('Norte has one critical route and two days of float on C', () => {
  const result = schedule(plan());
  assert.deepEqual(result.criticalWbs, ['A', 'B', 'D']);
  assert.deepEqual(result.floatDays, { A: 0, B: 0, C: 2, D: 0 });
  assert.equal(result.endExclusive, '2026-12-21');
  assert.equal(result.lastWorkDay, '2026-12-20');
  assert.deepEqual(result.tasks.map(t => [
    t.wbs, t.earlyStart, t.earlyEndExclusive, t.lateStart, t.lateEndExclusive, t.critical,
  ]), [
    ['A', '2026-12-14', '2026-12-16', '2026-12-14', '2026-12-16', true],
    ['B', '2026-12-16', '2026-12-20', '2026-12-16', '2026-12-20', true],
    ['C', '2026-12-16', '2026-12-18', '2026-12-18', '2026-12-20', false],
    ['D', '2026-12-20', '2026-12-21', '2026-12-20', '2026-12-21', true],
  ]);
  assert.deepEqual(task(result, 'D').blockingPredecessors, ['B']);
});

test('both routes are critical at a tie, then one more day of C shifts delivery by one', () => {
  const input = plan();
  input.tasks[2].durationDays = 4;
  const tied = schedule(input);
  assert.deepEqual(tied.criticalWbs, ['A', 'B', 'C', 'D']);
  assert.deepEqual(task(tied, 'D').blockingPredecessors, ['B', 'C']);
  input.tasks[2].durationDays++;
  const result = schedule(input);
  assert.deepEqual(result.criticalWbs, ['A', 'C', 'D']);
  assert.equal(result.endExclusive, '2026-12-22');
  assert.equal(result.floatDays.B, 1);
});

test('disconnected sinks share a finish, milestones add no days and start bounds bind', () => {
  const input = plan();
  input.tasks.push({ wbs: 'Z', predecessors: [], durationDays: 0, earliestStart: '2027-01-01' });
  const result = schedule(input);
  assert.equal(result.endExclusive, '2027-01-01');
  assert.equal(result.lastWorkDay, '2026-12-31');
  assert.deepEqual(result.criticalWbs, ['Z']);
  assert.equal(result.floatDays.D, 11);
  assert.deepEqual(task(result, 'Z').startReasons, ['EARLIEST_START']);
});

test('past work uses actual dates, in-flight work uses remaining days from the status date', () => {
  const input = plan();
  input.tasks[0].durationDays = 50;
  input.tasks[0].earliestStart = '2026-12-18';
  input.tasks[1].progress = { actualStart: '2026-12-17', statusDate: '2026-12-20', remainingDays: 2 };
  const result = schedule(input);
  assert.equal(task(result, 'A').earlyEndExclusive, '2026-12-16');
  assert.equal(task(result, 'B').earlyStart, '2026-12-17');
  assert.equal(task(result, 'B').earlyEndExclusive, '2026-12-22');
  assert.equal(result.endExclusive, '2026-12-23');
});

test('calendar arithmetic crosses leap day and DST changes without skipping a day', () => {
  const input = norteFixture().input.baseline;
  for (const [start, end] of [
    ['2024-02-26', '2024-03-04'], ['2026-09-03', '2026-09-10'], ['2026-12-29', '2027-01-05'],
  ]) {
    input.startDate = start;
    assert.equal(schedule(input).endExclusive, end);
  }
});

test('task and predecessor order cannot affect the result or mutate the input', () => {
  const input = plan();
  const before = structuredClone(input);
  const result = schedule(input);
  assert.deepEqual(input, before);
  input.tasks.reverse();
  input.tasks[0].predecessors.reverse();
  assert.equal(JSON.stringify(schedule(input)), JSON.stringify(result));
});

for (const [name, invalidate] of [
  ['cycle', p => p.tasks[0].predecessors.push('D')],
  ['self dependency', p => p.tasks[1].predecessors.push('B')],
  ['missing predecessor', p => p.tasks[2].predecessors.push('X')],
  ['repeated dependency', p => p.tasks[1].predecessors.push('A')],
  ['duplicate WBS', p => p.tasks.push(p.tasks[2])],
  ['blank WBS', p => p.tasks[2].wbs = ' '],
  ['negative duration', p => p.tasks[1].durationDays = -1],
  ['fractional duration', p => p.tasks[1].durationDays = 0.5],
  ['empty plan', p => p.tasks = []],
  ['invalid local date', p => p.startDate = '2026-02-29'],
  ['date overflow', p => p.tasks[2].durationDays = 4_000_000],
  ['unsupported calendar', p => p.calendar = 'WORKDAYS'],
  ['inverted progress', p => p.tasks[0].progress.actualEndExclusive = '2026-12-13'],
  ['contradictory dependency', p => p.tasks[1].progress = {
    actualStart: '2026-12-15', actualEndExclusive: '2026-12-17',
  }],
]) {
  test('rejects ' + name, () => {
    const input = plan();
    invalidate(input);
    assert.throws(() => schedule(input), error => error instanceof RangeError || error.name === 'ZodError');
  });
}

test('CPM agrees with enumerating every path across 1,024 five-task dependency graphs', () => {
  const durations = [2, 1, 3, 0, 2];
  const ids = ['K', 'D', 'P', 'M', 'A'];
  // Each of the ten possible forward edges is independently present or absent.
  for (let mask = 0; mask < 1024; mask++) {
    let edge = 0;
    const tasks = durations.map((durationDays, i) => ({
      wbs: ids[i], durationDays, predecessors: ids.slice(0, i).filter(() => (mask & (1 << edge++)) !== 0),
    }));
    const paths = [];
    function visit(path, length) {
      const last = path.at(-1);
      paths.push({ path, length });
      for (const next of tasks) {
        if (next.predecessors.includes(last)) visit([...path, next.wbs], length + next.durationDays);
      }
    }
    for (const t of tasks) visit([t.wbs], t.durationDays);
    const longest = Math.max(...paths.map(p => p.length));
    const result = schedule({ ...plan(), tasks, startDate: '2026-01-10' });
    assert.equal(result.endExclusive, '2026-01-' + (10 + longest), 'graph ' + mask);
    for (const t of tasks) {
      const through = Math.max(...paths.filter(p => p.path.includes(t.wbs)).map(p => p.length));
      assert.equal(result.floatDays[t.wbs], longest - through, 'graph ' + mask + ' at ' + t.wbs);
    }
  }
});

test('last day reflects actual work even when the project finished before its planned start', () => {
  const input = plan();
  input.tasks = [{
    wbs: 'A', durationDays: 2, predecessors: [],
    progress: { actualStart: '2026-12-12', actualEndExclusive: '2026-12-14' },
  }];
  assert.equal(schedule(input).lastWorkDay, '2026-12-13');
  input.startDate = '2026-12-16';
  assert.equal(schedule(input).lastWorkDay, '2026-12-13');
  input.tasks = [{ wbs: 'A', durationDays: 0, predecessors: [] }];
  assert.equal(schedule(input).lastWorkDay, null);
});
